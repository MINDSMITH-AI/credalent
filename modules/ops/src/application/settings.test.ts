import type { NewPlatformEntry } from '@credalent/audit';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ALERT_LINES, DEFAULT_APPROVAL_REQUIRED, OpsError, type AlertLines } from '../domain/settings.ts';
import { settingsUseCases, type SettingsStore } from './settings.ts';

// AIV-P2-039: the approval switch, against a faked store that logs each write in order. Synthetic ids.
const THEO = '0190d4a2-0000-7000-8000-00000000a002';

function setup(stored: boolean | null, lines: AlertLines | null = null) {
  const writes: string[] = [];
  const store: SettingsStore = {
    approvalRequired: async () => stored,
    setApprovalRequired: async (required) => void writes.push(`set ${required}`),
    alertLines: async () => lines,
    setAlertLines: async (next) => void writes.push(`set ${JSON.stringify(next)}`),
    recordPlatform: async (entry: NewPlatformEntry) =>
      void writes.push(
        `audit ${entry.action} ${JSON.stringify(entry.before)}→${JSON.stringify(entry.after)}: ${entry.note}`,
      ),
  };
  return { writes, settings: settingsUseCases({ inTransaction: (work) => work(store) }) };
}

describe('the approval switch', () => {
  it('is on by default for the pilot', async () => {
    expect(DEFAULT_APPROVAL_REQUIRED).toBe(true);
    expect(await setup(null).settings.approvalRequired()).toBe(true);
    expect(await setup(false).settings.approvalRequired()).toBe(false);
  });

  it('Scenario: Changing the switch is audited: the setting, then the platform entry from on to off, last', async () => {
    const { writes, settings } = setup(true);
    await settings.setApprovalRequired({ operatorId: THEO, required: false, reason: ' Pilot open to all ' });
    expect(writes).toEqual([
      'set false',
      'audit ops.approval_mode_changed {"approvalRequired":true}→{"approvalRequired":false}: Pilot open to all',
    ]);
  });

  it.each([
    ['a reason under 10 characters', true, false, 'too short', 'reason_required'],
    ['a value it already has', true, true, 'Pilot needs approval', 'unchanged'],
  ] as const)('refuses %s and writes nothing', async (_label, stored, required, reason, code) => {
    const { writes, settings } = setup(stored);
    await expect(settings.setApprovalRequired({ operatorId: THEO, required, reason })).rejects.toEqual(
      new OpsError(code),
    );
    expect(writes).toEqual([]);
  });
});

describe('the alert lines (AIV-P5-024)', () => {
  const thirty = { ...DEFAULT_ALERT_LINES, overridesMax: 30 };
  const reason = 'Pilot customers still tuning rubrics';

  it('start at 70% agreement, 25% overrides and 2 disputes', async () => {
    expect(await setup(null).settings.alertLines()).toEqual({ agreementMin: 70, overridesMax: 25, disputesMax: 2 });
  });

  it('Scenario: Change an alert line: the lines, then the audit entry with before, after and the reason, last', async () => {
    const { writes, settings } = setup(null);
    await settings.setAlertLines({ operatorId: THEO, lines: thirty, reason: ` ${reason} ` });
    expect(writes).toEqual([
      `set ${JSON.stringify(thirty)}`,
      `audit ops.alert_lines_changed ${JSON.stringify(DEFAULT_ALERT_LINES)}→${JSON.stringify(thirty)}: ${reason}`,
    ]);
  });

  it('changes only the lines it is sent, so an older page keeps what another operator set', async () => {
    const { writes, settings } = setup(null, { ...DEFAULT_ALERT_LINES, agreementMin: 65 });
    await settings.setAlertLines({ operatorId: THEO, lines: { overridesMax: 30 }, reason });
    expect(writes[0]).toBe(`set ${JSON.stringify({ agreementMin: 65, overridesMax: 30, disputesMax: 2 })}`);
  });

  it.each([
    ['a reason under 10 characters', thirty, 'too short'],
    ['the lines it already has', DEFAULT_ALERT_LINES, reason],
    ['a percent over 100', { ...thirty, agreementMin: 101 }, reason],
    ['half a dispute', { ...thirty, disputesMax: 1.5 }, reason],
  ])('refuses %s and writes nothing', async (_label, lines, why) => {
    const { writes, settings } = setup(null);
    await expect(settings.setAlertLines({ operatorId: THEO, lines, reason: why })).rejects.toThrow();
    expect(writes).toEqual([]);
  });
});
