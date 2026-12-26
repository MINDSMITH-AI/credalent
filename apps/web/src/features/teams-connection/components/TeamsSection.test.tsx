// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowOutcomeOf, outcomeOf, type TeamsView, type TranscriptsView } from '../domain/teams.ts';
import { TeamsSection } from './TeamsSection.tsx';
import { TeamsTranscripts } from './TeamsTranscripts.tsx';

// AIV-P1-198: "Microsoft Teams" on Your account, in each of its states.
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const intl = await intlConfig('en', 'Asia/Dubai');
const onConnect = vi.fn(async () => {});
const onDisconnect = vi.fn(async () => {});
const show = (view: Partial<TeamsView>) =>
  render(
    <IntlProvider {...intl}>
      <TeamsSection
        view={{ available: true, connection: null, outcome: null, ...view }}
        onConnect={onConnect}
        onDisconnect={onDisconnect}
      />
    </IntlProvider>,
  );

it('says what the connection is for and starts it, from the keyboard', async () => {
  const { container } = show({});
  expect(container.textContent).toContain(
    'Credalent uses this only to create interview meetings in your calendar. It does not read your other events.',
  );
  await userEvent.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Connect Microsoft Teams' }));
  await userEvent.keyboard('{Enter}');
  expect(onConnect).toHaveBeenCalledOnce();
  expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
});

it("connected: the organisation's name, and Disconnect", async () => {
  const { container } = show({ connection: { organisation: 'Meridian Talent' }, outcome: 'connected' });
  expect(container.textContent).toContain('Connected as a work account in Meridian Talent');
  expect(screen.queryByRole('alert')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
  expect(onDisconnect).toHaveBeenCalledOnce();
});

it("Scenario: The customer's admin has not consented", () => {
  show({ outcome: outcomeOf('admin_consent') });
  expect(screen.getByRole('alert').textContent).toContain(
    'Your Microsoft 365 admin must approve Credalent before you can connect Teams. Until then, paste the meeting link when you schedule.',
  );
});

it('without the app registration there is no button that leads nowhere', () => {
  const { container } = show({ available: false });
  expect(container.textContent).toContain('Connecting Microsoft Teams is not available yet.');
  expect(screen.queryByRole('button')).toBeNull();
});

it('a made-up word in the address says nothing', () => {
  expect([outcomeOf('connected'), outcomeOf('hacked'), outcomeOf(['failed']), outcomeOf(undefined)]).toEqual([
    'connected',
    null,
    null,
    null,
  ]);
});

describe('Settings > Interviews: Teams transcripts (AIV-P2-100)', () => {
  const onAllow = vi.fn(async () => {});
  const settings = (view: Partial<TranscriptsView>) =>
    render(
      <IntlProvider {...intl}>
        <TeamsTranscripts
          view={{ available: true, allowed: false, canEdit: true, outcome: null, ...view }}
          onAllow={onAllow}
        />
      </IntlProvider>,
    );

  it('Scenario: Allow Teams transcripts once: an admin starts it, and it then reads allowed', async () => {
    const { container } = settings({});
    await userEvent.click(screen.getByRole('button', { name: 'Allow Teams transcripts' }));
    expect(onAllow).toHaveBeenCalledOnce();
    expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
    cleanup();
    settings({ allowed: true, outcome: allowOutcomeOf('allowed') });
    expect(screen.getByText('Teams transcripts allowed')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a recruiter reads it with no button, and so does everyone while it is not available', () => {
    settings({ canEdit: false });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Only a workspace admin can change this.')).toBeTruthy();
    cleanup();
    settings({ available: false });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Not available yet. Interviewers can upload the transcript file instead.')).toBeTruthy();
  });

  it("the Microsoft 365 admin's refusal is said, and nothing changed", () => {
    settings({ outcome: allowOutcomeOf('refused') });
    expect(screen.getByRole('alert').textContent).toContain('did not approve it, so nothing changed.');
  });
});
