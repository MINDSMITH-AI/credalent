// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption, nativeSelect } from '@credalent/ui/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setWorkWeek } from '@/features/settings/services/setWorkWeek.ts';
import { HiringDefaults } from '@/features/settings/components/HiringDefaults.tsx';
import { SignInTimings } from '@/features/settings/components/SignInTimings.tsx';
import {
  DEFAULT_SETTINGS,
  DEFAULTS_KEYS,
  SIGN_IN_KEYS,
  type SettingsPatch,
  type WorkspaceSettings,
} from '@/features/settings/domain/settings.ts';
import { useSettingsController } from '@/features/settings/hooks/useSettingsController.ts';
import { MembersClient } from './MembersClient.tsx';
import { HiringDefaultsClient } from './SettingsClient.tsx';

// AIV-P1-052, AIV-P1-108: the Hiring defaults and "Invitations and sign-in" forms with their controller; the server
// action is replaced by `save`.
vi.mock('@/features/settings/services/saveSettings.ts', () => ({ saveSettings: vi.fn() }));
vi.mock('@/features/settings/services/setWorkWeek.ts', () => ({ setWorkWeek: vi.fn() }));
vi.mock('@/features/settings/services/setTimeZone.ts', () => ({ setTimeZone: vi.fn() }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const echo = async (s: SettingsPatch): Promise<WorkspaceSettings> =>
  ({ ...DEFAULT_SETTINGS, ...s }) as WorkspaceSettings;
const pick = (keys: readonly string[], s: WorkspaceSettings = DEFAULT_SETTINGS) =>
  Object.fromEntries(keys.map((k) => [k, s[k as keyof WorkspaceSettings]]));
const SAVED = 'Settings saved. New links, invitations and sessions use them. Existing ones keep their expiry.';

type Props = { saved?: WorkspaceSettings; canEdit?: boolean; save?: (s: SettingsPatch) => Promise<WorkspaceSettings> };

function Defaults(props: Props) {
  const view = useSettingsController(props.saved ?? DEFAULT_SETTINGS, DEFAULTS_KEYS, props.save ?? echo);
  return (
    <IntlProvider {...intl}>
      <HiringDefaults view={view} canEdit={props.canEdit ?? true} />
    </IntlProvider>
  );
}

function SignIn(props: Props) {
  const view = useSettingsController(props.saved ?? DEFAULT_SETTINGS, SIGN_IN_KEYS, props.save ?? echo);
  return (
    <IntlProvider {...intl}>
      <SignInTimings view={view} canEdit={props.canEdit ?? true} />
    </IntlProvider>
  );
}

const reminders = () => screen.getByLabelText('Evidence request reminders');
const feedback = () => screen.getByLabelText('Feedback to candidates not taken forward');
const shortlist = () => screen.getByLabelText<HTMLInputElement>('Client shortlist link lasts');
const saveDefaults = () => screen.getByRole('button', { name: 'Save defaults' });
const timings = (name: string) => screen.getByRole('button', { name });
const openTimings = (name: string) => userEvent.click(timings(name));
const selected = (select: HTMLElement) => select.textContent;

describe('Hiring defaults', () => {
  it('Scenario: the drawn rows, the guardrails with no control, and one primary button', () => {
    render(<Defaults />);
    expect(selected(reminders())).toBe('After 2 days, at most twice');
    expect(selected(feedback())).toBe('Never');
    for (const name of ['No automatic rejection', 'Human decision']) {
      const row = screen.getByText(name).parentElement?.parentElement as HTMLElement;
      expect(within(row).getByText('Always on')).toBeTruthy();
      expect(within(row).queryByRole('combobox')).toBeNull();
      expect(within(row).queryByRole('checkbox')).toBeNull();
      expect(within(row).queryByRole('button')).toBeNull();
    }
    expect(screen.getAllByRole('button', { name: 'Save defaults' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Edit rounds' }).getAttribute('href')).toBe('/app/settings/rounds');
    expect(timings('Links and reminders').getAttribute('aria-expanded')).toBe('false');
  });

  it('Scenario: Reminder presets save the stored timings, and only the defaults', async () => {
    const save = vi.fn(echo);
    render(<Defaults save={save} />);
    await chooseOption(userEvent, reminders(), 'After 3 days, once');
    await userEvent.click(saveDefaults());
    expect(save).toHaveBeenCalledWith({
      ...pick(DEFAULTS_KEYS),
      evidenceFollowUpAfterDays: 3,
      evidenceFollowUpMax: 1,
    });
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(selected(reminders())).toBe('After 3 days, once');
  });

  it('Scenario: "Never" sends no reminder and "Decided per job" turns feedback on', async () => {
    const save = vi.fn(echo);
    render(<Defaults save={save} />);
    await chooseOption(userEvent, reminders(), 'Never');
    await chooseOption(userEvent, feedback(), 'Decided per job');
    await userEvent.click(saveDefaults());
    expect(save).toHaveBeenCalledWith({
      ...pick(DEFAULTS_KEYS),
      evidenceFollowUpMax: 0,
      candidateFeedbackEnabled: true,
    });
  });

  it('Scenario: A stored value outside the presets', () => {
    render(<Defaults saved={{ ...DEFAULT_SETTINGS, evidenceFollowUpAfterDays: 4, evidenceFollowUpMax: 2 }} />);
    expect(selected(reminders())).toBe('Custom: after 4 days, at most 2 times');
    expect(nativeSelect(reminders()).selectedOptions[0]?.disabled).toBe(true);
  });

  // SAFETY: mutation check: parseForm accepted any number (no bounds check) -> this test failed (save was called)
  it('Scenario: A value out of range opens its folded timings, is explained, and is not saved', async () => {
    const save = vi.fn(echo);
    render(<Defaults save={save} />);
    await openTimings('Links and reminders');
    await userEvent.clear(shortlist());
    await userEvent.type(shortlist(), '45');
    await userEvent.click(saveDefaults());
    const error = screen.getByText('Enter a number from 1 to 30');
    expect(shortlist().getAttribute('aria-describedby')).toContain(error.id);
    expect(shortlist().getAttribute('aria-invalid')).toBe('true');
    expect(timings('Links and reminders').getAttribute('aria-expanded')).toBe('true');
    expect(save).not.toHaveBeenCalled();
  });

  it('Scenario: Saving a timing, then restoring its default', async () => {
    const save = vi.fn(echo);
    render(<Defaults save={save} />);
    await openTimings('Links and reminders');
    await userEvent.clear(shortlist());
    await userEvent.type(shortlist(), '7');
    await userEvent.click(saveDefaults());
    expect(save).toHaveBeenLastCalledWith({ ...pick(DEFAULTS_KEYS), clientShareLinkDays: 7 });
    expect(await screen.findByText('Default: 14')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Use default for Client shortlist link lasts' }));
    await userEvent.click(saveDefaults());
    expect(save).toHaveBeenLastCalledWith(pick(DEFAULTS_KEYS));
    expect(screen.queryByText(/^Default:/)).toBeNull();
  });

  it('Scenario: Other roles read only', () => {
    render(<Defaults canEdit={false} />);
    expect(reminders()).toHaveProperty('disabled', true);
    expect(feedback()).toHaveProperty('disabled', true);
    expect(shortlist().readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save defaults' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Edit rounds' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Use default/ })).toBeNull();
  });

  it('Scenario: A failed save keeps the edits', async () => {
    render(<Defaults save={() => Promise.reject(new Error('down'))} />);
    await chooseOption(userEvent, reminders(), 'After 3 days, once');
    await userEvent.click(saveDefaults());
    expect((await screen.findByRole('alert')).textContent).toBe('Settings were not saved. Try again.');
    expect(selected(reminders())).toBe('After 3 days, once');
  });
});

describe('Members and roles > Invitations and sign-in', () => {
  it('saves only its own timings, with a secondary button', async () => {
    const save = vi.fn(echo);
    render(<SignIn save={save} />);
    await openTimings('Invitations and sign-in');
    const invitations = screen.getByLabelText('Team invitations last');
    await userEvent.clear(invitations);
    await userEvent.type(invitations, '10');
    const button = screen.getByRole('button', { name: 'Save timings' });
    expect(button.className).not.toContain('bg-action');
    await userEvent.click(button);
    expect(save).toHaveBeenCalledWith({ invitationDays: 10, sessionIdleHours: 12, sessionMaxDays: 30 });
  });

  it('explains a value out of range and saves nothing', async () => {
    const save = vi.fn(echo);
    render(<SignIn save={save} />);
    await openTimings('Invitations and sign-in');
    const idle = screen.getByLabelText('Sign out after inactivity');
    await userEvent.clear(idle);
    await userEvent.type(idle, '24');
    await userEvent.click(screen.getByRole('button', { name: 'Save timings' }));
    expect(screen.getByText('Enter a number from 1 to 12')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('is read-only for other roles', () => {
    render(<SignIn canEdit={false} />);
    expect(screen.getByLabelText<HTMLInputElement>('Team invitations last').readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save timings' })).toBeNull();
  });
});

// AIV-P1-353, AIV-P1-354: the work week and the time zone rows.
const showChoices = (canEdit: boolean) =>
  render(
    <IntlProvider {...intl}>
      <HiringDefaultsClient settings={DEFAULT_SETTINGS} canEdit={canEdit} workspace="Meridian Talent" />
    </IntlProvider>,
  );

describe('the work week and time zone choices', () => {
  it('anyone but an admin reads them, with no button to change them', () => {
    showChoices(false);
    expect(screen.getByText('Only an admin can change the work week.')).toBeTruthy();
    expect(screen.getByText('Only an admin can change the time zone.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
  });

  it('a change without a reason says so and is not sent', async () => {
    showChoices(true);
    await userEvent.click(screen.getAllByRole('button', { name: 'Change' })[0] as HTMLElement);
    await userEvent.click(screen.getByRole('button', { name: 'Change work week' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter a reason.');
    expect(setWorkWeek).not.toHaveBeenCalled();
  });
});

// AIV-P2-208: the people moved to the Team pages; Settings links to the ones this member may open.
const People = (props: { team: boolean; roles: boolean; groups: boolean }) => (
  <IntlProvider {...intl}>
    <MembersClient settings={DEFAULT_SETTINGS} canEdit={props.team} {...props} />
  </IntlProvider>
);
const links = () => screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

describe('Members and roles in Settings links to the team pages', () => {
  it('the owner and admins get "Team", "Groups" and "What each role can do", and no members table here', () => {
    render(<People team roles groups />);
    expect(links()).toEqual([
      ['Team', '/app/settings/members'],
      ['Groups', '/app/settings/groups'],
      ['What each role can do', '/app/settings/members/roles'],
    ]);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite member' })).toBeNull();
  });

  // SAFETY: mutation check: drew the "Team" link whatever `team` said -> this test failed
  it('a recruiter gets only "What each role can do": the list would answer 403', () => {
    render(<People team={false} roles groups={false} />);
    expect(links()).toEqual([['What each role can do', '/app/settings/members/roles']]);
  });

  it("a group's leader gets their groups too, and no team list (AIV-P2-216)", () => {
    render(<People team={false} roles groups />);
    expect(links()).toEqual([
      ['Groups', '/app/settings/groups'],
      ['What each role can do', '/app/settings/members/roles'],
    ]);
  });
});
