import { getTranslations } from '@credalent/i18n';
import { expect, it } from 'vitest';
import { confirmationId, confirmView } from './confirm.ts';

// AIV-P1-548: what the confirm page says of each state. A 403 and a not-found are the app's own pages.
const t = await getTranslations('en', 'Asia/Dubai');
const summary = 'Request evidence from Sara Al Qahtani for Senior AI Engineer.';

it.each([
  [{ status: 'ready', tool: 'request_evidence', summary }, 'Prepared in Claude. Nothing has been sent yet.', summary],
  [{ status: 'done', tool: 'request_evidence', summary }, 'Sent. You can go back to Claude.', summary],
  [{ status: 'done', tool: 'send_interview_invitation', summary }, 'Sent. You can go back to Claude.', summary],
  // Choosing contacts nobody, so it is not "Sent".
  [{ status: 'done', tool: 'choose_for_interview', summary }, 'Done. You can go back to Claude.', summary],
  [{ status: 'stale' }, 'This preview has expired or changed. Ask Claude to prepare it again.', null],
] as const)('%o', (step, message, shown) => {
  expect(confirmView(t, { client: 'Claude', ...step })).toEqual({ status: step.status, message, summary: shown });
});

it('names an assistant it cannot recognise in plain words', () => {
  expect(confirmView(t, { client: 'other', status: 'stale' }).message).toBe(
    'This preview has expired or changed. Ask your assistant to prepare it again.',
  );
});

it('takes an opaque id only', () => {
  expect(confirmationId.safeParse('0190d4a2-0000-7000-a000-000000000001').success).toBe(true);
  expect(confirmationId.safeParse('sara-al-qahtani').success).toBe(false);
});
