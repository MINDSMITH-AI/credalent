/** @vitest-environment jsdom */
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JobRoundPlanClient } from './RoundPlanClient.tsx';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/features/round-plan/services/saveRoundPlan.ts', () => ({ saveRoundPlan: async () => 'saved' }));

afterEach(cleanup);

// The switcher navigates by clicking a real link (JobSwitcher.test.tsx), so any link to another page stands for it.
describe('AIV-P1-712 Scenario: Unsaved rounds', () => {
  it('leaving with edited rounds asks first; Keep editing stays, Discard changes leaves, and saved rounds leave silently', async () => {
    const user = userEvent.setup();
    const left = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
        {/* oxlint-disable-next-line next/no-html-link-for-pages -- a stand-in for the router link: jsdom has no router */}
        <a href="/app/jobs/j2/interviews" onClick={left}>
          QA Automation Engineer
        </a>
        <JobRoundPlanClient
          jobId="j1"
          rounds={[{ name: 'Technical', format: 'video_call', competencyIds: null }]}
          source="job"
          competencies={null}
          canEdit
          roundsInUse={0}
        />
      </IntlProvider>,
    );
    const leave = () => user.click(screen.getByRole('link', { name: 'QA Automation Engineer', hidden: true }));
    await user.click(screen.getByRole('button', { name: 'Edit rounds' }));
    await leave();
    expect(left).toHaveBeenCalledOnce();

    await user.type(screen.getByRole('textbox'), ' deep dive');
    await leave();
    expect(left).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(push).not.toHaveBeenCalled();
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Technical deep dive');

    await leave();
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(push).toHaveBeenCalledWith('/app/jobs/j2/interviews');

    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(/saved/i);
    await leave();
    expect(left).toHaveBeenCalledTimes(2);
  });
});
