// Microsoft Graph's mail for a linked folder (AIV-P2-174, ADR-034), with `fetch`. Read only. Every message and
// attachment is asked for under the folder's own path, and `$select` never names a body, subject or sender. Its answers
// hold mail, so a failure keeps the HTTP status and nothing else.
import { log } from '@credalent/observability';
import { z } from 'zod';
import type { OutlookFolder, OutlookMail } from '../application/outlookImport.ts';
import { OutlookMailError } from '../domain/outlook.ts';

const GRAPH = 'https://graph.microsoft.com/v1.0';
/** The picker's bounds. shortcut: folders past them or deeper than three are not offered; page the picker if asked. */
const MAX_FOLDERS = 200;
const MAX_DEPTH = 3;

const id = z.string().min(1);
const page = <T extends z.ZodType>(item: T) =>
  z.object({
    value: z.array(item),
    '@odata.nextLink': z.string().optional(),
    '@odata.deltaLink': z.string().optional(),
    '@odata.count': z.number().int().optional(),
  });
const folderSchema = z.object({ id, displayName: z.string(), childFolderCount: z.number().optional() });
const messageSchema = z.object({ id, hasAttachments: z.boolean().optional(), '@removed': z.unknown().optional() });
const attachmentSchema = z.object({
  id,
  '@odata.type': z.string().optional(),
  name: z.string().nullish(),
  isInline: z.boolean().optional(),
});

const at = (folderId: string) => `${GRAPH}/me/mailFolders/${encodeURIComponent(folderId)}`;
const inFolder = (folderId: string, messageId: string) =>
  `${at(folderId)}/messages/${encodeURIComponent(messageId)}/attachments`;

const subscriptionSchema = z.object({ id, expirationDateTime: z.iso.datetime({ offset: true }) });

async function get(
  token: string,
  url: string,
  request: { method: string; body?: unknown } = { method: 'GET' },
): Promise<Response> {
  // Graph's own links come back to us: the token goes nowhere else.
  if (!url.startsWith(`${GRAPH}/`)) throw new OutlookMailError('failed');
  let response: Response;
  try {
    response = await fetch(url, {
      // Ids that survive a move within the mailbox.
      method: request.method,
      headers: {
        authorization: `Bearer ${token}`,
        prefer: 'IdType="ImmutableId", odata.maxpagesize=10',
        ...(request.body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(request.body !== undefined && { body: JSON.stringify(request.body) }),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    log.warn({ area: 'outlook', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'mail request failed');
    throw new OutlookMailError('busy');
  }
  if (response.ok) return response;
  log.warn({ area: 'outlook', 'http.status_code': response.status }, 'mail request refused');
  // A forgotten cursor is not always a 410, and can be a 404. Only the error's code is read: the rest can quote the mail.
  if (response.status >= 400 && response.status < 500) {
    const body = errorSchema.safeParse(await response.json().catch(() => null));
    if (body.success && STALE_CODES.includes(body.data.error.code.toLowerCase())) throw new OutlookMailError('stale');
  }
  if (response.status === 404) throw new OutlookMailError('gone');
  if (response.status === 409) throw new OutlookMailError('conflict');
  if (response.status === 410) throw new OutlookMailError('stale');
  const wait = Number(response.headers.get('retry-after'));
  if (response.status === 429 || response.status >= 500)
    throw new OutlookMailError('busy', Number.isFinite(wait) && wait > 0 ? Math.min(wait, 3600) : 300);
  throw new OutlookMailError('failed');
}

const errorSchema = z.object({ error: z.object({ code: z.string() }) });
const STALE_CODES = ['syncstatenotfound', 'resyncrequired'];

async function json<T extends z.ZodType>(
  token: string,
  url: string,
  schema: T,
  request?: { method: string; body?: unknown },
): Promise<z.output<T>> {
  const response = await get(token, url, request);
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new OutlookMailError('failed');
  return parsed.data;
}

/** Every item of a list, following Graph's next links. */
async function all<T extends z.ZodType>(token: string, url: string, item: T, max: number) {
  const items: z.output<T>[] = [];
  for (let next: string | undefined = url; next && items.length < max;) {
    const found: { value: z.output<T>[]; '@odata.nextLink'?: string | undefined } = await json(token, next, page(item));
    items.push(...found.value);
    next = found['@odata.nextLink'];
  }
  return items.slice(0, max);
}

export function createOutlookMail(): OutlookMail {
  return {
    async folders(token) {
      const found: OutlookFolder[] = [];
      const walk = async (url: string, parent: string, depth: number): Promise<void> => {
        for (const folder of await all(token, url, folderSchema, MAX_FOLDERS)) {
          if (found.length >= MAX_FOLDERS) return;
          const path = parent ? `${parent} / ${folder.displayName}` : folder.displayName;
          found.push({ id: folder.id, path });
          if (folder.childFolderCount && depth < MAX_DEPTH)
            await walk(`${at(folder.id)}/childFolders?$select=id,displayName,childFolderCount`, path, depth + 1);
        }
      };
      await walk(`${GRAPH}/me/mailFolders?$select=id,displayName,childFolderCount`, '', 1);
      return found;
    },

    async folder(token, folderId) {
      const { displayName } = await json(token, `${at(folderId)}?$select=displayName`, z.object({ displayName: id }));
      const query = new URLSearchParams({
        $filter: 'hasAttachments eq true',
        $count: 'true',
        $select: 'id',
        $top: '1',
      });
      const counted = await json(token, `${at(folderId)}/messages?${query}`, page(messageSchema));
      if (counted['@odata.count'] === undefined) throw new OutlookMailError('failed');
      return { name: displayName, emailsWithAttachments: counted['@odata.count'] };
    },

    async page(token, folderId, cursor) {
      const url = cursor ?? `${at(folderId)}/messages/delta?changeType=created&$select=id,hasAttachments`;
      const found = await json(token, url, page(messageSchema));
      const next = found['@odata.nextLink'] ?? found['@odata.deltaLink'];
      if (!next) throw new OutlookMailError('failed');
      return {
        withAttachments: found.value.filter((m) => m.hasAttachments && !m['@removed']).map((m) => m.id),
        cursor: next,
        more: found['@odata.nextLink'] !== undefined,
      };
    },

    async attachments(token, folderId, messageId) {
      const url = `${inFolder(folderId, messageId)}?$select=id,name,isInline`;
      // shortcut: the 50 first attachments of an email are taken, the rest are not read or listed; raise or list them if
      // an application email ever carries more.
      return (await all(token, url, attachmentSchema, 50)).map((a) => ({
        id: a.id,
        name: a.name ?? '',
        inline: a.isInline === true,
        kind: a['@odata.type']?.endsWith('itemAttachment')
          ? 'item'
          : a['@odata.type']?.endsWith('referenceAttachment')
            ? 'link'
            : 'file',
      }));
    },

    async subscribe(token, folderId, { url, clientState, expiresAt }) {
      const made = await json(token, `${GRAPH}/subscriptions`, subscriptionSchema, {
        method: 'POST',
        body: {
          changeType: 'created',
          notificationUrl: url,
          resource: `me/mailFolders('${encodeURIComponent(folderId)}')/messages`,
          expirationDateTime: expiresAt.toISOString(),
          clientState,
        },
      });
      return { id: made.id, expiresAt: new Date(made.expirationDateTime) };
    },

    async renew(token, subscriptionId, expiresAt) {
      const renewed = await json(
        token,
        `${GRAPH}/subscriptions/${encodeURIComponent(subscriptionId)}`,
        subscriptionSchema,
        {
          method: 'PATCH',
          body: { expirationDateTime: expiresAt.toISOString() },
        },
      );
      return new Date(renewed.expirationDateTime);
    },

    async unsubscribe(token, subscriptionId) {
      await get(token, `${GRAPH}/subscriptions/${encodeURIComponent(subscriptionId)}`, { method: 'DELETE' });
    },

    async content(token, folderId, messageId, attachmentId, maxBytes) {
      const url = `${inFolder(folderId, messageId)}/${encodeURIComponent(attachmentId)}/$value`;
      const response = await get(token, url);
      const chunks: Buffer[] = [];
      let size = 0;
      try {
        for await (const chunk of response.body ?? []) {
          chunks.push(Buffer.from(chunk));
          size += chunk.length;
          if (size > maxBytes) break;
        }
      } catch {
        throw new OutlookMailError('failed');
      }
      return Buffer.concat(chunks).subarray(0, maxBytes + 1);
    },
  };
}
