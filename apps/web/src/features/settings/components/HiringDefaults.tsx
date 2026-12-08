import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Chip, Label, Select } from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  LINK_KEYS,
  REMINDER_CHOICES,
  reminderChoice,
  type ReminderPreset,
  type SettingsView,
} from '../domain/settings.ts';
import { FoldedTimings, SaveArea } from './SettingFields.tsx';

const row = 'flex flex-wrap items-center gap-x-6 gap-y-2.5 border-t border-border py-4';
const titleCol = 'flex min-w-0 flex-[1_1_280px] flex-col gap-0.5';
const note = 'text-meta text-text-2';

function Row({ title, help, children }: { title: ReactNode; help: ReactNode; children: ReactNode }) {
  return (
    <div className={row}>
      <div className={titleCol}>
        {title}
        {help}
      </div>
      <div className="flex-[0_1_auto]">{children}</div>
    </div>
  );
}

/** A guardrail no setting can switch off (AGENTS.md 1.5): a lock, "Always on", and no control. */
function Locked({ name }: { name: 'noRejection' | 'humanDecision' }) {
  const t = useTranslations('settings.defaults');
  return (
    <Row
      title={<span className="font-semibold text-text">{t(`${name}.label`)}</span>}
      help={<p className={note}>{t(`${name}.help`)}</p>}
    >
      <Chip icon={<LockIcon />}>{t('alwaysOn')}</Chip>
    </Row>
  );
}

/**
 * Hiring defaults (AIV-P1-108): the artboard's rows backed by stored settings (evidence request reminders, feedback to
 * candidates not taken forward), the interview rounds link, the two guardrails, then "Links and reminders" folded, and
 * "Save defaults". An admin edits; anyone else reads, with no controls that change anything.
 */
export function HiringDefaults({ view, canEdit }: { view: SettingsView; canEdit: boolean }) {
  const t = useTranslations('settings.defaults');
  const choice = reminderChoice(view.form);
  return (
    <form
      noValidate
      className="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (canEdit) void view.onSave();
      }}
    >
      <Row
        title={<Label htmlFor="setting-reminders">{t('reminders.label')}</Label>}
        help={
          <p id="setting-reminders-help" className={note}>
            {t('reminders.help')}
          </p>
        }
      >
        <Select
          id="setting-reminders"
          className="min-w-50"
          value={choice}
          disabled={!canEdit}
          aria-describedby="setting-reminders-help"
          onChange={(event) => view.onReminders(event.target.value as ReminderPreset)}
        >
          {REMINDER_CHOICES.map((c) => (
            <option key={c} value={c}>
              {t(`reminders.${c}`)}
            </option>
          ))}
          {choice === 'custom' && (
            <option value="custom" disabled>
              {t('reminders.custom', {
                after: Number(view.form.evidenceFollowUpAfterDays),
                max: Number(view.form.evidenceFollowUpMax),
              })}
            </option>
          )}
        </Select>
      </Row>
      <Row
        title={<Label htmlFor="setting-feedback">{t('feedback.label')}</Label>}
        help={
          <p id="setting-feedback-help" className={note}>
            {t('feedback.help')}
          </p>
        }
      >
        <Select
          id="setting-feedback"
          className="min-w-50"
          value={view.form.candidateFeedbackEnabled ? 'perJob' : 'never'}
          disabled={!canEdit}
          aria-describedby="setting-feedback-help"
          onChange={(event) => view.onChange('candidateFeedbackEnabled', event.target.value === 'perJob')}
        >
          <option value="perJob">{t('feedback.perJob')}</option>
          <option value="never">{t('feedback.never')}</option>
        </Select>
      </Row>
      {/* The default interview rounds (AIV-P2-096) have their own editor; only an admin opens it. */}
      {canEdit && (
        <Row
          title={<span className="font-semibold text-text">{t('rounds.label')}</span>}
          help={<p className={note}>{t('rounds.help')}</p>}
        >
          <Link href="/app/settings/rounds" className={buttonClassName('secondary', 'compact')}>
            {t('rounds.edit')}
          </Link>
        </Row>
      )}
      <Locked name="noRejection" />
      <Locked name="humanDecision" />
      <FoldedTimings title={t('links.title')} help={t('links.help')} keys={LINK_KEYS} view={view} canEdit={canEdit} />
      {canEdit && <SaveArea view={view} label={t('save')} variant="primary" />}
    </form>
  );
}

function LockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}
