import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { statusOf } from '@credalent/notifications';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { emptyForm, gulfFields, type ComposeForm } from '@/features/ops/domain/messages.ts';
import { composeFacts, getMessage, platformOperator } from '@/server/operator';
import { ComposeClient } from './ComposeClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('news.write');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.messages.compose.title') };
}

// `edit` changes a planned message; `from` is "Send again": a new one, filled in. Opaque ids only.
const query = z.object({ edit: z.uuid().optional().catch(undefined), from: z.uuid().optional().catch(undefined) });

export default async function NewMessagePage({ searchParams }: PageProps<'/ops/notifications/new'>) {
  await platformOperator('news.write');
  const { edit, from } = query.parse(await searchParams);
  const id = edit ?? from;
  const [facts, found] = await Promise.all([composeFacts(), id ? getMessage(id) : null]);
  if (id && !found) notFound();
  // A message that has gone cannot be edited: the server refuses it too.
  if (edit && found && statusOf(found, new Date()) !== 'planned') notFound();
  const form: ComposeForm = found
    ? {
        roles: found.roles,
        scope: found.scope,
        problemId: found.problemId ?? '',
        workspaceIds: found.workspaceIds,
        service: found.service,
        kind: found.kind,
        title: found.title,
        body: found.body,
        button: found.button,
        target: found.target,
        ...(edit ? { when: 'later', ...gulfFields(found.sendAt) } : { when: 'now', day: '', time: '' }),
      }
    : emptyForm;
  return <ComposeClient facts={facts} initial={form} editing={edit ?? null} />;
}
