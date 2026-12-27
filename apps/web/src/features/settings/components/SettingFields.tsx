import { useTranslations } from '@credalent/i18n/react';
import { Accordion, Button, Input, Label, SuccessBanner, type ButtonVariant } from '@credalent/ui';
import type { ReactNode } from 'react';
import {
  changedFromDefault,
  DEFAULT_SETTINGS,
  SETTING_BOUNDS,
  SETTING_UNITS,
  type NumberSetting,
  type SettingsView,
} from '../domain/settings.ts';

const note = 'text-meta text-text-2';

/**
 * A numeric setting (AIV-P1-052): its label, the allowed range, and "Default: N" with "Use
 * default" when it differs. Read-only for anyone but an admin.
 */
function NumberField({ k, view, canEdit }: { k: NumberSetting; view: SettingsView; canEdit: boolean }) {
  const t = useTranslations('settings');
  const id = `setting-${k}`;
  const label = t(`fields.${k}.label`);
  const bounds = SETTING_BOUNDS[k];
  const invalid = view.invalid.includes(k);
  const changed = changedFromDefault(view.form, k);
  const helpKey = `fields.${k}.help` as 'fields.monthlyCloseTarget.help';
  const hasHelp = t.has(helpKey);
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {hasHelp && (
        <p id={`${id}-help`} className={note}>
          {t(helpKey)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          className="w-24"
          value={view.form[k]}
          readOnly={!canEdit}
          aria-invalid={invalid || undefined}
          aria-describedby={[hasHelp && `${id}-help`, `${id}-hint`, invalid && `${id}-error`].filter(Boolean).join(' ')}
          onChange={(event) => view.onChange(k, event.target.value)}
        />
        <span id={`${id}-hint`} className={note}>
          {t(`hint.${SETTING_UNITS[k]}`, bounds)}
        </span>
        {changed && <span className={note}>{t('default', { value: DEFAULT_SETTINGS[k] })}</span>}
        {changed && canEdit && (
          <Button
            type="button"
            variant="ghost"
            aria-label={t('useDefaultFor', { label })}
            onClick={() => view.onUseDefault(k)}
          >
            {t('useDefault')}
          </Button>
        )}
      </div>
      {invalid && (
        <p id={`${id}-error`} role="alert" className="text-meta font-bold text-err-text">
          {t('range', bounds)}
        </p>
      )}
    </div>
  );
}

/**
 * Timings the artboard has no row for, folded under a summary (AIV-P1-108): closed until opened, or until a save finds
 * one of them out of range.
 */
export function FoldedTimings(props: {
  title: string;
  keys: readonly NumberSetting[];
  view: SettingsView;
  canEdit: boolean;
  children?: ReactNode;
}) {
  const { title, keys, view, canEdit, children } = props;
  return (
    <Accordion title={title} open={view.open} onOpenChange={view.onToggle} className="pt-2 first:pt-0">
      <div className="flex flex-col gap-5">
        {keys.map((k) => (
          <NumberField key={k} k={k} view={view} canEdit={canEdit} />
        ))}
      </div>
      {children}
    </Accordion>
  );
}

/** A section's save: the saved and failed lines, then its one button. Admins only; others see no button. */
export function SaveArea({ view, label, variant }: { view: SettingsView; label: string; variant: ButtonVariant }) {
  const t = useTranslations('settings');
  const tForm = useTranslations('forms');
  const saving = view.status === 'saving';
  return (
    <div className="flex flex-col gap-3 pt-4">
      <SuccessBanner>{view.status === 'saved' && t('saved')}</SuccessBanner>
      {view.status === 'failed' && (
        <p role="alert" className="text-body font-bold text-err-text">
          {t('failed')}
        </p>
      )}
      <div>
        {/* Every section's button reads "Save"; `label` ("Save defaults") is its name, so they can be told apart. */}
        <Button type="submit" variant={variant} disabled={saving} aria-label={saving ? undefined : label}>
          {saving ? t('saving') : tForm('save')}
        </Button>
      </div>
    </div>
  );
}
