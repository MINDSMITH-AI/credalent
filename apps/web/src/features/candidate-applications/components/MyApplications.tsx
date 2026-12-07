import { inProgress, type MyApplication } from '@credalent/candidate-accounts';
import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Card } from '@credalent/ui';
import Link from 'next/link';

// My applications, the free part of the CDash artboard (docs/01-design/artboards/CDash.dc.html).
// Deviations:
// - no Plus tag, "Manage subscription", gap report, portfolio, tailored CVs, interview preparation or matches: Plus
//   (AIV-P4-009, AIV-P4-013 to AIV-P4-015); the list therefore takes the full width;
// - no evidence request card yet: AIV-P3-013. The summary line already counts the requests;
// - "View job" only while the job is open: a job taken down has no page to open. It is the standard 40 px button, not
//   the artboard's small one (target size, DESIGN.md).

export type MyApplicationsProps = { firstName: string; applications: MyApplication[] };

export function MyApplications({ firstName, applications }: MyApplicationsProps) {
  const t = useTranslations('candidate');
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title tracking-tight">{t('shell.myApplications')}</h1>
        {applications.length > 0 && (
          <p className="text-text-2">
            {t('myApplications.summary', {
              name: firstName,
              applications: applications.filter((a) => inProgress(a.stage)).length,
              requests: applications.filter((a) => a.requestWaiting).length,
            })}
          </p>
        )}
      </div>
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
                  <p className="text-meta text-text-2">
                    {a.location
                      ? t('jobs.descriptorAndLocation', { descriptor: a.descriptor, location: a.location })
                      : a.descriptor}
                  </p>
                </div>
                <div className="min-w-0 flex-1 basis-52">
                  <p className="font-medium">{t(`myApplications.stage.${a.stage}`, { round: a.round ?? 0 })}</p>
                  <p className="text-meta text-text-2">
                    {t(`myApplications.next.${a.stage}`, { round: a.round ?? 0, next: (a.round ?? 0) + 1 })}
                  </p>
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
