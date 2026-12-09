// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ConsentLines } from './ConsentLines.tsx';

// AIV-P1-200: what the people who run the interview read of the candidate’s answers. Synthetic cast only.
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const lines = (consent: Parameters<typeof ConsentLines>[0]['consent']) => {
  render(
    <IntlProvider {...intl}>
      <ConsentLines consent={consent} scheduledAt="2026-12-08T10:00:00.000Z" />
    </IntlProvider>,
  );
  return within(screen.getByRole('list', { name: 'Candidate’s answers' }));
};

describe('ConsentLines', () => {
  // SAFETY: mutation check: read a missing answer as yes (`consent?.transcription !== false`) -> this test failed
  it('no answer reads as notes only and no tasks, never as agreed', () => {
    const list = lines(null);
    expect(list.getByText('Notes only · no transcription')).toBeTruthy();
    expect(list.getByText('No tasks')).toBeTruthy();
    expect(list.queryByText('Transcription agreed')).toBeNull();
    expect(list.queryByText('Tasks agreed')).toBeNull();
    expect(list.queryByText('Extra time requested')).toBeNull();
  });

  it('a yes and a no look alike: only the icon and the word differ, so neither reads as pass or fail', () => {
    const agreed = lines({
      transcription: true,
      challenges: false,
      extraTime: false,
      wordingVersion: 'v',
      withdrawnAt: null,
    });
    const yes = agreed.getByText('Transcription agreed').closest('[class]')?.className;
    const no = agreed.getByText('No tasks').closest('[class]')?.className;
    expect(yes).toBe(no);
  });
});
