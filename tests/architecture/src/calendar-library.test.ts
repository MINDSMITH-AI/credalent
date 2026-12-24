import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// AGENTS.md section 4 allows FullCalendar in one file only, which is loaded by dynamic import (AIV-P1-305).
// SAFETY: mutation check: `import '@fullcalendar/react'` added to CalendarSection.tsx -> this test failed
it('only InterviewCalendar.tsx imports @fullcalendar, and its test mocks it', () => {
  const files = execFileSync(
    'git',
    ['grep', '-lE', `['"]@fullcalendar/`, '--', 'apps/*.ts', 'apps/*.tsx', 'packages/*.ts', 'packages/*.tsx'],
    {
      cwd: join(import.meta.dirname, '..', '..', '..'),
      encoding: 'utf8',
    },
  );
  // Its own component test names the library only to mock it, so the test never loads it (AIV-P1-729).
  expect(files.trim().split('\n')).toEqual([
    'apps/web/src/features/interviews/components/InterviewCalendar.test.tsx',
    'apps/web/src/features/interviews/components/InterviewCalendar.tsx',
  ]);
});
