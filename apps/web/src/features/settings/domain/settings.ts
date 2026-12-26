// The workspace settings screen (AIV-P1-052, re-ported to the Settings artboard in AIV-P1-108). Pure: no React, no I/O
// (ADR-003). The bounds and defaults are the workspaces module's (AIV-P1-051); this file only groups and parses them.
import {
  DEFAULT_SETTINGS,
  editableSettingsSchema,
  SETTING_BOUNDS,
  settingsPatchSchema,
  type EditableSettings,
  type NumberSetting,
  type SettingsPatch,
  type WorkspaceSettings,
} from '@credalent/workspaces';

export { DEFAULT_SETTINGS, SETTING_BOUNDS };
export type { NumberSetting, SettingsPatch, WorkspaceSettings };

/**
 * The page's built sections, in the artboard's order. Clients (agencies only) is not drawn and follows Members and
 * roles; Emails, Privacy and data, and Plan and billing are not built, so not offered.
 */
export const SETTINGS_SECTIONS = ['branding', 'members', 'clients', 'defaults', 'interviews', 'integrations'] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number];

// The connector switch is not on these forms: it has its own preview and reason (Integrations, AIV-P1-227).
export type SettingKey = keyof EditableSettings;

/** Members and roles > "Invitations and sign-in": timings the artboard has no row for, folded away. */
export const SIGN_IN_KEYS = ['invitationDays', 'sessionIdleHours', 'sessionMaxDays'] as const satisfies NumberSetting[];
/** Hiring defaults > "Links and reminders": timings the artboard has no row for, folded away. */
export const LINK_KEYS = [
  'clientShareLinkDays',
  'evidencePortalLinkDays',
  'mergeUndoDays',
  'scorecardReminderMax',
  'pilotPassLinePercent',
  'monthlyCloseTarget',
] as const satisfies NumberSetting[];
/** What "Save defaults" sends: the drawn rows and the folded timings under them. */
export const DEFAULTS_KEYS = [
  'evidenceFollowUpAfterDays',
  'evidenceFollowUpMax',
  'candidateFeedbackEnabled',
  ...LINK_KEYS,
] as const satisfies SettingKey[];

/** Each numeric setting's unit, for its hint ("1 to 30 days"). */
export const SETTING_UNITS: Record<NumberSetting, 'days' | 'hours' | 'times' | 'percent' | 'jobs'> = {
  clientShareLinkDays: 'days',
  invitationDays: 'days',
  sessionIdleHours: 'hours',
  sessionMaxDays: 'days',
  mergeUndoDays: 'days',
  evidenceFollowUpAfterDays: 'days',
  evidenceFollowUpMax: 'times',
  evidencePortalLinkDays: 'days',
  scorecardReminderMax: 'times',
  pilotPassLinePercent: 'percent',
  monthlyCloseTarget: 'jobs',
};

/** What the form holds: numbers as typed, so "24" or "" can be shown and explained before anything is sent. */
export type SettingsFormValues = Record<NumberSetting, string> & { candidateFeedbackEnabled: boolean };

const isNumberSetting = (key: SettingKey): key is NumberSetting => key in SETTING_BOUNDS;

export const toForm = (settings: WorkspaceSettings): SettingsFormValues => ({
  ...(Object.fromEntries(
    (Object.keys(SETTING_BOUNDS) as NumberSetting[]).map((key) => [key, String(settings[key])]),
  ) as Record<NumberSetting, string>),
  candidateFeedbackEnabled: settings.candidateFeedbackEnabled,
});

/**
 * The section's settings to save, and only those, so one section's save never overwrites another's; or its numeric
 * fields out of range (each shown "Enter a number from <min> to <max>").
 */
export function parseForm(
  form: SettingsFormValues,
  keys: readonly SettingKey[],
): { settings: SettingsPatch } | { invalid: NumberSetting[] } {
  const invalid = keys.filter(isNumberSetting).filter((key) => {
    const text = form[key].trim();
    return !/^\d+$/.test(text) || !editableSettingsSchema.shape[key].safeParse(Number(text)).success;
  });
  if (invalid.length > 0) return { invalid };
  return {
    settings: settingsPatchSchema.parse(
      Object.fromEntries(keys.map((key) => [key, isNumberSetting(key) ? Number(form[key]) : form[key]])),
    ),
  };
}

/** Whether the field differs from the approved default, so it shows "Default: N" and "Use default". */
export const changedFromDefault = (form: SettingsFormValues, key: NumberSetting) =>
  form[key].trim() !== String(DEFAULT_SETTINGS[key]);

// "Evidence request reminders", the artboard's three choices over evidenceFollowUpAfterDays and evidenceFollowUpMax.
const PRESETS = { twice: { after: 2, max: 2 }, once: { after: 3, max: 1 } } as const;
export const REMINDER_CHOICES = ['twice', 'once', 'never'] as const;
export type ReminderPreset = (typeof REMINDER_CHOICES)[number];
/** A stored pair no choice matches is "custom", shown read-only with its values. */
export type ReminderChoice = ReminderPreset | 'custom';

/** The choice the form's values make: no reminder at all is "Never", whatever the delay. */
export function reminderChoice(form: SettingsFormValues): ReminderChoice {
  const after = Number(form.evidenceFollowUpAfterDays);
  const max = Number(form.evidenceFollowUpMax);
  if (max === 0) return 'never';
  if (after === PRESETS.twice.after && max === PRESETS.twice.max) return 'twice';
  if (after === PRESETS.once.after && max === PRESETS.once.max) return 'once';
  return 'custom';
}

/** The values a choice sets; "Never" keeps the delay, which then sends nothing. */
export const reminderValues = (
  choice: ReminderPreset,
): Partial<Pick<SettingsFormValues, 'evidenceFollowUpAfterDays' | 'evidenceFollowUpMax'>> =>
  choice === 'never'
    ? { evidenceFollowUpMax: '0' }
    : { evidenceFollowUpAfterDays: String(PRESETS[choice].after), evidenceFollowUpMax: String(PRESETS[choice].max) };

export type SettingsStatus = 'idle' | 'saving' | 'saved' | 'failed';

/**
 * One section's form: the values as typed, the fields out of range, the save state and the handlers. `open` is the
 * section's folded timings, opened when a save finds one of them out of range.
 */
export type SettingsView = {
  form: SettingsFormValues;
  invalid: NumberSetting[];
  status: SettingsStatus;
  open: boolean;
  onToggle: (open: boolean) => void;
  onChange: (key: SettingKey, value: string | boolean) => void;
  onReminders: (choice: ReminderPreset) => void;
  onUseDefault: (key: NumberSetting) => void;
  onSave: () => Promise<void>;
};

/** The "Invite member" button's id: the page's assistant suggestion presses it. */
export const INVITE_BUTTON_ID = 'invite-member';
