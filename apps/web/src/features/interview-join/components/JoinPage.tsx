'use client';

// AIV-P1-199: the candidate's interview page. No artboard draws it; it follows the upload page (Portal.dc.html), whose
// frame the route puts around it: heading, lead, one card, note, 48 px primary action. Deviations: no name in the heading
// (the page names nobody), and "Join the call" is a link styled as the primary button, which opens the call in its own
// window; it appears only after the guidelines are ticked, because the server sends the meeting link only then.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { buttonClassName, Checkbox } from '@credalent/ui';
import { useId, type ReactNode } from 'react';
import { GUIDELINE_LINES, type JoinModel } from '../domain/joinInterview.ts';

const heading = 'font-display text-[clamp(28px,4vw,36px)] leading-[1.15] font-bold tracking-[-0.02em] text-balance';
const lead = 'max-w-[62ch] text-[16px] leading-6 text-text-2';

/**
 * A link that is not open, or too many tries: no name of anyone or of the job. A link that closes mid-visit says what
 * (portal)/not-found.tsx says, never why it closed (AIV-P1-346).
 */
export function JoinClosed({ reason }: { reason: 'gone' | 'limited' }) {
  const t = useTranslations();
  return (
    <>
      <h1 className={heading}>{t(reason === 'gone' ? 'access.linkTitle' : 'interviewJoin.pageTitle')}</h1>
      <p className={lead}>{t(reason === 'gone' ? 'access.linkBody' : 'interviewJoin.limited')}</p>
    </>
  );
}

export function JoinPage({ model, consent }: { model: JoinModel; consent?: ReactNode }) {
  const t = useTranslations('interviewJoin');
  // shortcut: one wording exists (interview-guidelines@1, which `page.wording` always names); a second version adds its
  // namespace here and picks by `page.wording`, so a tick made on the first keeps showing it.
  const g = useTranslations('interviewJoin.guidelines.interview-guidelines@1');
  const errorId = useId();
  const zone = zoneLabel(useTimeZone());
  const { page, result } = model;
  const at = new Date(page.scheduledAt);
  // `gone` never reaches here: JoinInterview shows JoinClosed instead.
  const problem = result && result.status !== 'read' && result.status !== 'gone' ? result.status : null;
  return (
    <>
      <div className="flex flex-col gap-2.5">
        <h1 className={heading}>{t('heading')}</h1>
        <p className={lead}>
          {t('lead', {
            round: page.roundName
              ? t('roundNamed', { n: page.round, name: page.roundName })
              : t('round', { n: page.round }),
            jobTitle: page.jobTitle,
            zone,
          })}
        </p>
      </div>
      <div className="rounded-card border border-border bg-surface p-6 shadow-1">
        <p className="text-meta font-semibold text-text-2">{t('whenLabel')}</p>
        <p className="mt-1 text-[18px] font-semibold tabular-nums">{t('when', { at, zone })}</p>
      </div>
      <section aria-labelledby="before-you-join" className="flex flex-col gap-4">
        <h2 id="before-you-join" className="font-display text-[20px] font-bold">
          {g('heading')}
        </h2>
        <ul className="flex list-disc flex-col gap-2 ps-6 text-[16px] leading-6">
          {GUIDELINE_LINES.map((line) => (
            <li key={line}>{g(line)}</li>
          ))}
        </ul>
        <Checkbox
          label={g('tick')}
          checked={page.read || model.pending}
          // aria-disabled, not disabled: a disabled box drops the focus when Space ticks it.
          aria-disabled={page.read || model.pending}
          onChange={(event) => event.target.checked && !page.read && model.onRead()}
          aria-describedby={errorId}
        />
        {/* Mounted empty, so a message that appears is announced. */}
        <p id={errorId} role="alert" className="text-meta font-semibold text-err-text empty:hidden">
          {problem && t(problem)}
        </p>
      </section>
      {consent}
      {page.meetingTool === null && <p className="text-[16px] leading-6">{t('noLink')}</p>}
      {page.meetingTool && page.meetingUrl && (
        <div className="flex flex-col gap-3">
          <a
            href={page.meetingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${buttonClassName('primary', 'large')} self-start no-underline`}
          >
            {t('join', { tool: t(`tool.${page.meetingTool}`) })}
          </a>
          <p className="rounded-[10px] border border-border bg-surface-subtle px-3.5 py-3 text-meta text-text-2">
            {t('joinNote')}
          </p>
        </div>
      )}
    </>
  );
}
