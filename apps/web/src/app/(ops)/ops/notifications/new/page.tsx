import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { emptyForm, formFrom } from '@/features/ops/domain/messages.ts';
import { composeFacts, getMessage, platformOperator } from '@/server/operator';
import { ComposeClient } from './ComposeClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('news.write');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.messages.compose.title') };
}

// `edit` changes a planned message; `from` is "Send again": a new one, filled in; `workspace` is the company it is
// written to, from its Messages tab (AIV-P2-245). Opaque ids only.
const optionalId = z.uuid().optional().catch(undefined);
const query = z.object({ edit: optionalId, from: optionalId, workspace: optionalId });

export default async function NewMessagePage({ searchParams }: PageProps<'/ops/notifications/new'>) {
  await platformOperator('news.write');
  const { edit, from, workspace } = query.parse(await searchParams);
  const id = edit ?? from;
  const [facts, found] = await Promise.all([composeFacts(), id ? getMessage(id) : null]);
  if (id && !found) notFound();
  // A message that has gone cannot be edited: the server refuses it too.
  const changeable = found?.status === 'planned' || (found?.status === 'held' && !found.sentCount);
  if (edit && found && !changeable) notFound();
  const can = { mayActNow: facts.mayActNow, chooseWorkspaces: facts.names !== null };
  // Only a company the role may choose from the list: anything else leaves the form as it starts.
  const company = facts.names?.find((each) => each.id === workspace);
  const blank = company ? { ...emptyForm, scope: 'chosen' as const, workspaceIds: [company.id] } : emptyForm;
  const form = found ? formFrom(found, edit ? 'edit' : 'from', can) : blank;
  return <ComposeClient facts={facts} initial={form} editing={edit ?? null} />;
}
