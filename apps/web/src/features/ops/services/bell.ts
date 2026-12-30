'use server';

import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { z } from 'zod';
import { ageIn } from '@/features/notifications/domain/age.ts';
import { openOperatorBell, platformOperator, setOperatorBellEmail, type BellNeed } from '@/server/operator';
import { needsHref, NEEDS_PAGES, newsHref, type BellPanel } from '../domain/bell.ts';

/** Opens the operator's own bell (AIV-P2-230): its rows in words. Reading only, besides the time it was opened. */
export async function openBell(): Promise<BellPanel> {
  await platformOperator('console.open');
  const { needs, news, more, failed, waiting, approvals, seenAt, email, now } = await openOperatorBell();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const age = ageIn(t, defaultTimeZone, now);
  const company = (name: string | null) => name ?? t('ops.bell.unknownCompany');
  const lineOf = ({ kind, company: name, number, candidateEnding, workspaceId }: BellNeed) => {
    if (kind !== 'support') return workspaceId ? company(name) : null;
    const who = workspaceId
      ? company(name)
      : candidateEnding
        ? t('ops.bell.candidate', { ending: candidateEnding })
        : null;
    return number && who ? t('ops.bell.request', { number, who }) : (number ?? who);
  };
  return {
    needs: needs.map((item) => ({
      key: `${item.kind}:${item.id}:${item.at.getTime()}`,
      kind: item.kind,
      title: t(`ops.bell.item.${item.kind}`, { count: item.count }),
      line: lineOf(item),
      age: age(item.at),
      href: needsHref(item),
      isNew: false,
    })),
    news: news.map((item, i) => ({
      key: `${item.what}:${i}`,
      kind: item.kind,
      title: t(`ops.bell.item.${item.what}`),
      line: item.workspaceId && company(item.company),
      age: age(item.at),
      href: newsHref(item),
      isNew: seenAt === null || item.at > seenAt,
    })),
    more: Object.entries(more).map(([kind, count]) => {
      const of = kind as keyof typeof NEEDS_PAGES;
      return { kind: of, count, href: NEEDS_PAGES[of] };
    }),
    unread: failed.map((source) => t('ops.bell.unread', { source: t(`ops.bell.source.${source}`) })),
    waiting,
    approvals,
    email,
  };
}

/** Turns the operator's own bell emails on or off (AIV-P2-231). */
export async function setBellEmail(on: boolean): Promise<{ ok: boolean }> {
  await platformOperator('console.open');
  const parsed = z.boolean().safeParse(on);
  if (!parsed.success) return { ok: false };
  return setOperatorBellEmail(parsed.data).then(
    () => ({ ok: true }),
    () => ({ ok: false }),
  );
}
