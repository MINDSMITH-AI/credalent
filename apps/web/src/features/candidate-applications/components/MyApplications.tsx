import { inProgress, type MyApplication } from '@credalent/candidate-accounts';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Card } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';

// My applications, the free part of the CDash artboard (docs/01-design/artboards/CDash.dc.html).
// Deviations:
// - no Plus tag, "Manage subscription", gap report, portfolio, tailored CVs, interview preparation or matches: Plus
//   (AIV-P4-009, AIV-P4-013 to AIV-P4-015); the list therefore takes the full width;
// - the request card names the competencies asked about, not the artboard's per-item titles, which a request does not
//   store (as on the portal), and drops "About two minutes" (packages/i18n/test/copy.test.ts);
// - "Evidence sent" is a line of its own under the stage, which it does not replace (AIV-P3-013);
// - "View job" only while the job is open: a job taken down has no page to open. It is the standard 40 px button, not
//   the artboard's small one (target size, DESIGN.md).

export type MyApplicationsProps = { firstName: string; applications: MyApplication[] };

export function MyApplications({ firstName, applications }: MyApplicationsProps) {
  const t = useTranslations('candidate');
  const format = useFormatter();
  // A closed application asks for nothing more, even with its request still open.
  const waiting = applications.flatMap((a) =>
    a.request?.state === 'waiting' && inProgress(a.stage) ? [{ ...a, request: a.request }] : [],
  );
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title tracking-tight">{t('shell.myApplications')}</h1>
        {applications.length > 0 && (
          <p className="text-text-2">
            {t('myApplications.summary', {
              name: firstName,
              applications: applications.filter((a) => inProgress(a.stage)).length,
              requests: waiting.length,
            })}
          </p>
        )}
      </div>
      {waiting.map(({ id, title, request }, i) => (
        <section
          key={id}
          aria-labelledby={`request-${request.id}`}
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-card border border-text bg-surface px-6 py-5 shadow-1"
        >
          <div className="flex flex-1 basis-90 flex-col gap-1">
            <h2 id={`request-${request.id}`} className="text-[16px] leading-6 font-semibold">
              {t('myApplications.asked', { count: request.count })}
            </h2>
            <p className="text-meta text-text-2">
              {request.names.length > 0
                ? t('myApplications.askedAbout', {
                    title,
                    names: format.list(request.names, { type: 'conjunction' }),
                  })
                : t('myApplications.askedFor', { title })}
            </p>
          </div>
          {/* One primary per view (DESIGN.md): the first request's. */}
          <Link
            href={`/candidates/me/requests/${request.id}` as Route}
            aria-label={t('myApplications.addEvidenceFor', { title })}
            className={buttonClassName(i === 0 ? 'primary' : 'secondary')}
          >
            {t('myApplications.addEvidence')}
          </Link>
        </section>
      ))}
      {applications.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-text-2">{t('myApplications.empty')}</p>
          <Link href="/candidates/jobs" className={buttonClassName('primary')}>
            {t('myApplications.browse')}
          </Link>
        </div>
      ) : (
        <Card level={2} title={t('myApplications.applications')}>
          <ul>
            {applications.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center gap-x-6 gap-y-2.5 border-t border-border py-4 last:pb-0"
              >
                <div className="min-w-0 flex-1 basis-64">
                  <h3 className="font-semibold">{a.title}</h3>
                  <p className="text-meta text-text-2 empty:hidden">
                    {a.descriptor && a.location
                      ? t('jobs.descriptorAndLocation', { descriptor: a.descriptor, location: a.location })
                      : a.descriptor}
                  </p>
                </div>
                <div className="min-w-0 flex-1 basis-52">
                  <p className="font-medium">{t(`myApplications.stage.${a.stage}`, { round: a.round ?? 0 })}</p>
                  <p className="text-meta text-text-2">
                    {t(`myApplications.next.${a.stage}`, { round: a.round ?? 0, next: (a.round ?? 0) + 1 })}
                  </p>
                  {a.request?.state === 'sent' && <p className="text-meta">{t('myApplications.evidenceSent')}</p>}
                </div>
                {a.slug && (
                  // The visible words lead the name, so voice users can say what they see (WCAG 2.5.3).
                  <Link
                    href={`/candidates/jobs/${a.slug}`}
                    aria-label={t('jobs.viewJobFor', { title: a.title })}
                    className={buttonClassName('secondary')}
                  >
                    {t('jobs.viewJob')}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
