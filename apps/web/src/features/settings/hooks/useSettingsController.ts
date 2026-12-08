import { useState } from 'react';
import {
  DEFAULT_SETTINGS,
  parseForm,
  reminderValues,
  toForm,
  type NumberSetting,
  type SettingKey,
  type SettingsFormValues,
  type SettingsStatus,
  type SettingsView,
  type WorkspaceSettings,
} from '../domain/settings.ts';
import { saveSettings } from '../services/saveSettings.ts';

/**
 * One settings section's form (AIV-P1-052, AIV-P1-108): the values as typed, the fields out of range, and saving only
 * `keys`. A value out of range is explained, its folded timings opened, and nothing is sent; a failed save keeps the
 * edits in the form.
 */
export function useSettingsController(
  saved: WorkspaceSettings,
  keys: readonly SettingKey[],
  save = saveSettings,
): SettingsView {
  const [form, setForm] = useState<SettingsFormValues>(() => toForm(saved));
  const [invalid, setInvalid] = useState<NumberSetting[]>([]);
  const [status, setStatus] = useState<SettingsStatus>('idle');
  const [open, setOpen] = useState(false);
  // An edit clears the last save's message and the fields' own errors, which described the old values.
  const set = (values: Partial<SettingsFormValues>) => {
    setForm((f) => ({ ...f, ...values }));
    setInvalid((current) => current.filter((k) => !(k in values)));
    setStatus('idle');
  };

  return {
    form,
    invalid,
    status,
    open,
    onToggle: setOpen,
    onChange: (key, value) => set({ [key]: value }),
    onReminders: (choice) => set(reminderValues(choice)),
    onUseDefault: (key) => set({ [key]: toForm(DEFAULT_SETTINGS)[key] }),
    async onSave() {
      const parsed = parseForm(form, keys);
      if ('invalid' in parsed) {
        setInvalid(parsed.invalid);
        setOpen(true);
        setStatus('idle');
        return;
      }
      setInvalid([]);
      setStatus('saving');
      try {
        setForm(toForm(await save(parsed.settings)));
        setStatus('saved');
      } catch {
        setStatus('failed');
      }
    },
  };
}
