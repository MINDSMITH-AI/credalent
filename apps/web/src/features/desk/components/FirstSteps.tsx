'use client';
// AIV-P1-786: My desk of a workspace with no job, for who adds jobs: the first steps in order, in place of empty cards.
// No artboard draws it. "Add a job" is the view's one primary action; approving the guide and adding CVs happen on a
// job, so they have no link yet. The demo workspace line is the one "Your jobs" shows with no open job (AIV-P1-295).

import { useTranslations } from '@credalent/i18n/react';
import { Card, buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import type { DemoWorkspace } from '../domain/desk.ts';

export function FirstSteps({
  canInvite,
  demo,
  switchTo,
}: {
  /** Owner and admins invite colleagues (`member.invite`); anyone else is told to ask one. */
  canInvite: boolean;
  demo: DemoWorkspace | null;
  switchTo: (workspaceId: string) => Promise<void>;
}) {
  const t = useTranslations('desk.firstSteps');
  const d = useTranslations('desk.simple');
  const addJob = useTranslations('desk')('addJob');
  const steps = [
    {
      key: 'job',
      action: (
        <Link href="/app/jobs/new" className={buttonClassName('primary', 'wrap')}>
          {addJob}
        </Link>
      ),
    },
    { key: 'guide' },
    { key: 'cvs' },
    {
      key: 'invite',
      action: canInvite && (
        <Link href="/app/settings/members" className={buttonClassName('secondary', 'wrap')}>
          {t('inviteAction')}
        </Link>
      ),
    },
  ] as const;
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col gap-4">
      <p className="text-body text-text-2">{d('noJobs')}</p>
      <ol className="flex list-decimal flex-col gap-4 ps-6">
        {steps.map((step) => (
          <li key={step.key}>
            <b className="block text-text">{t(`${step.key}.title`)}</b>
            <span className="block text-meta text-text-2">
              {t(step.key === 'invite' && !canInvite ? 'invite.ask' : `${step.key}.body`)}
            </span>
            {'action' in step && step.action && <span className="mt-2 inline-block">{step.action}</span>}
          </li>
        ))}
      </ol>
      {demo && (
        <form action={switchTo.bind(null, demo.workspaceId)}>
          <button
            type="submit"
            className="inline-flex min-h-11 cursor-pointer items-center text-body font-bold text-text underline underline-offset-2"
          >
            {d('demoWorkspace', { name: demo.name })}
          </button>
        </form>
      )}
    </Card>
  );
}
