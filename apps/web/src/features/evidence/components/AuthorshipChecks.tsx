'use client';
// The Evidence stage's "Authorship checks" panel (AIV-P1-106), ported from docs/01-design/artboards/Evidence.dc.html.
// Every outcome and reason is derived from what the repository reader stored; nothing else is claimed. Deviations:
// - "Their own work" / "Not their work", not "Her own work" / "Not his work": no pronoun is stored.
// - "Shared, confirmed" is "Shared work": "confirmed" needs a second independent source and none exists for a
//   repository (AGENTS.md 1.6); the artboard's "Not his work" for a small copy is "Small share of the work" unless the
//   read is a stored fork. Eight outcomes, each an icon and a word (the artboard draws four); a read with no commit
//   matched to the candidate is "Authorship unclear" with its own reason and counts for nothing (AIV-P1-459).
// - Reasons "History matches the dates on her CV", "Maintainer since 2022…", "Shared credit shown on his profile" and "He
//   has been asked to walk through it live" are left out: the reader stores no commit dates, maintainers, profile credit
//   or request. Reasons quote only the stored commit numbers; the no-login limit follows the cast's own sentence.
// - A "Being checked" line and "Ask them to walk through it live" are added. The action opens the Evidence page's own
//   evidence request preview (AIV-P1-038) and sends nothing until a person confirms; once a request was sent the line
//   shows its stored state and date instead. Left out for hiring owners, as the request column is.
// - The panel is a full-width section under the matrix, not beside "Ready for the next step" as drawn, so the matrix
//   and its next step keep their own layout; its own loading skeleton and retry leave the rest of the page standing.
// - Rows are the job's ranked candidates in ranking order, one per repository read, all shown: nothing here changes a
//   stage, rank or visibility, and a fork or inaccessible repository counts zero (AGENTS.md 1.5, 1.6).

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Chip, type ChipTone } from '@credalent/ui';
import { CheckCheck, CircleHelp, GitFork, Hourglass, Mic, Minus, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { canAskLive, offersLive, sentRequest, type AuthorshipRow } from '../domain/authorshipChecks.ts';

type AuthorshipChecksProps = {
  view: { status: 'loading' } | { status: 'error'; onRetry: () => void } | { status: 'ready'; rows: AuthorshipRow[] };
  /** "Ask them to walk through it live": opens the shared evidence request preview, for admins and recruiters only. */
  onAskLive?: ((row: AuthorshipRow) => void) | undefined;
};

const icon = (Glyph: typeof CheckCheck) => <Glyph aria-hidden="true" className="size-3.5 shrink-0" />;

// Status colour always travels with an icon and a word (DESIGN.md). Thin or unclear authorship is a gap, so it is info or
// neutral, never a warning or error; "Not their work" is the one err tone.
const OUTCOMES: Record<AuthorshipRow['check']['outcome'], { tone: ChipTone; icon: ReactNode }> = {
  own: { tone: 'ok', icon: icon(CheckCheck) },
  unclear: { tone: 'info', icon: icon(CircleHelp) },
  unmatched: { tone: 'info', icon: icon(CircleHelp) },
  shared: { tone: 'neutral', icon: icon(Users) },
  small: { tone: 'neutral', icon: icon(Minus) },
  fork: { tone: 'err', icon: icon(GitFork) },
  check_live: { tone: 'info', icon: icon(Mic) },
  checking: { tone: 'neutral', icon: icon(Hourglass) },
};

export function AuthorshipChecks({ view, onAskLive }: AuthorshipChecksProps) {
  const t = useTranslations('authorshipChecks');
  const rows = view.status === 'ready' ? view.rows : [];
  return (
    <section aria-labelledby="authorship-checks">
      <Card
        level={2}
        title={<span id="authorship-checks">{t('title')}</span>}
        loading={view.status === 'loading'}
        loadingLabel={t('loading')}
      >
        <p className="pb-2 text-body text-text-2">{t('intro')}</p>
        {view.status === 'error' && (
          <div role="alert" className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
            <span className="text-body text-text-2">{t('error')}</span>
            <Button size="compact" onClick={view.onRetry}>
              {t('retry')}
            </Button>
          </div>
        )}
        {view.status === 'ready' &&
          (rows.length === 0 ? (
            <p className="border-t border-border pt-3 text-body text-text-2">{t('empty')}</p>
          ) : (
            <ul aria-label={t('caption')}>
              {rows.map((row) => (
                <AuthorshipLine key={row.key} row={row} onAskLive={onAskLive} />
              ))}
            </ul>
          ))}
      </Card>
    </section>
  );
}

function AuthorshipLine({ row, onAskLive }: { row: AuthorshipRow; onAskLive: AuthorshipChecksProps['onAskLive'] }) {
  const t = useTranslations('authorshipChecks');
  const tStatus = useTranslations('evidence.repositoryStatus');
  const tRequest = useTranslations('jobEvidence.requestStatus');
  const { outcome, counts } = row.check;
  const { tone, icon: glyph } = OUTCOMES[outcome];
  const name = row.name ?? t('unnamed');
  const sent = sentRequest(row.request);
  const reason = (() => {
    if (outcome === 'fork') return tStatus('fork');
    if (outcome === 'check_live') return tStatus('not_accessible');
    if (outcome === 'checking' || !counts) return tStatus('pending');
    return t(`reason.${outcome}`, {
      authored: counts.authoredCommits,
      total: counts.totalCommits,
      generated: counts.generatedOnlyCommits,
      truncated: counts.truncated ? 'yes' : 'no',
    });
  })();
  return (
    <li className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t border-border py-3">
      <span className="min-w-0 flex-[1_1_200px]">
        <span className="font-semibold">{name}</span>
        <span className="block text-meta text-text-2">{row.repository}</span>
      </span>
      <Chip tone={tone} icon={glyph}>
        {t(`outcome.${outcome}`)}
      </Chip>
      <span className="basis-full text-meta text-text-2">{reason}</span>
      {offersLive(row) && (
        <span className="basis-full">
          {sent ? (
            <span className="text-meta text-text-2">
              {sent.sentAt ? tRequest(sent.status, { sentAt: new Date(sent.sentAt) }) : tRequest('sentUndated')}
            </span>
          ) : (
            onAskLive &&
            canAskLive(row) && (
              <Button
                size="compact"
                aria-label={t('askLiveLabel', { name, repository: row.repository })}
                onClick={() => onAskLive(row)}
              >
                {t('askLive')}
              </Button>
            )
          )}
        </span>
      )}
    </li>
  );
}
