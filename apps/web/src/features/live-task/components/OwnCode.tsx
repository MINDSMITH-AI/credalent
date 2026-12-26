'use client';

// AIV-P2-103: the lines of the candidate's own file a live task asks about, read-only, on the interviewer's preview and
// the candidate's page. No artboard draws it: a monospace block under the file's path and lines, which scrolls in both
// directions and is a keyboard stop of its own. Plain text from the server: nothing runs, and nothing is fetched.
import { useTranslations } from '@credalent/i18n/react';
import { useId } from 'react';
import type { CodeRange, TaskPage } from '../domain/liveTask.ts';

/** "eval/grader.py · lines 40–92". */
export function CodeLabel({ code: { path, startLine, endLine } }: { code: CodeRange }) {
  const t = useTranslations('liveTaskPage.code');
  return t(startLine === endLine ? 'line' : 'lines', { path, start: String(startLine), end: String(endLine) });
}

export function OwnCode({ code }: { code: NonNullable<TaskPage['code']> }) {
  const labelId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p id={labelId} className="font-mono text-meta wrap-anywhere">
        <CodeLabel code={code} />
      </p>
      <section
        aria-labelledby={labelId}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll area is a stop so it scrolls by keyboard
        tabIndex={0}
        dir="ltr"
        className="max-h-96 overflow-auto rounded-control border border-border bg-surface-subtle py-3"
      >
        <pre className="font-mono text-meta leading-5">
          {code.excerpt.split('\n').map((line, i) => (
            <span key={i} className="flex">
              <span className="w-14 shrink-0 pe-4 text-end text-text-2 tabular-nums select-none">
                {code.startLine + i}
              </span>
              <span>{`${line}\n`}</span>
            </span>
          ))}
        </pre>
      </section>
    </div>
  );
}
