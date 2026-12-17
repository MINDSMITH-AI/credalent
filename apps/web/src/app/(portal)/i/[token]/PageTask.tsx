'use client';

// AIV-P2-102: the task the interviewer sent, on the candidate's interview page (`/i/[token]`), beside the call. No artboard
// draws it; it is the live task page (TaskPage) under the interview page's own heading, which names it "Your interviewer
// sent a task". Nothing appears until a task is sent; the page asks for it every 5 seconds, and asks for no screen
// permission and sends nothing on tab switch, focus loss or paste.
import { useTranslations } from '@credalent/i18n/react';
import { useEffect, useId } from 'react';
import { TaskPage } from '@/features/live-task/components/TaskPage.tsx';
import type { TaskPage as TaskPageData } from '@/features/live-task/domain/liveTask.ts';
import { usePageTaskController } from '@/features/live-task/hooks/usePageTaskController.ts';
import { useTaskPageController } from '@/features/live-task/hooks/useTaskPageController.ts';

/** The slot on the interview page: empty until a task is sent. */
export function PageTask({ token }: { token: string }) {
  const { shown, onEnded } = usePageTaskController(token);
  return shown && <Sent key={shown.key} token={token} initial={shown.page} onEnded={onEnded} />;
}

function Sent({ token, initial, onEnded }: { token: string; initial: TaskPageData; onEnded: () => void }) {
  const t = useTranslations('liveTaskPage');
  const headingId = useId();
  const model = useTaskPageController(token, initial, 'page');
  const { ended } = model;
  useEffect(() => {
    if (ended) onEnded();
  }, [ended, onEnded]);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6">
      <h2 id={headingId} className="font-display text-section font-bold">
        {t('sentHeading')}
      </h2>
      {/* A status region: an answer sent by the clock is announced. */}
      {ended ? (
        <output className="block text-lead leading-6 text-text-2">{t(ended)}</output>
      ) : (
        <TaskPage model={model} heading="h3" />
      )}
    </section>
  );
}
