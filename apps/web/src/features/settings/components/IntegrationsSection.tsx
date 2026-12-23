'use client';
// AIV-P1-227: the Settings artboard's Integrations section (docs/01-design/artboards/Settings.dc.html): the lead and a
// row in its pattern (title and line on the start side, the action on the end side, a rule above), for ChatGPT and
// Claude. "Turn on" and "Turn off" open the shared preview-confirm card with a required reason. Deviations:
// - the artboard has no "ChatGPT and Claude" row: its copy is the ticket's, until the canvas draws it (later artboard copy);
// - the artboard's other rows (applicant tracking system, calendar, email, team chat, single sign-on) are not built:
//   no ticket connects them yet, and a "Connect" button that does nothing would mislead;
// - the section's title and lead are drawn by SettingsSection on the Settings page (AIV-P1-108), so the row's name is
//   an h3 under them;
// - the row shows its state ("On" or "Off", with an icon and the word) beside its button, which the artboard's
//   "Connect" rows do not need;
// - a recruiter sees the state read-only with a line saying only an admin changes it, and no button: only an admin
//   holds `workspace.settings`.

import { useTranslations } from '@credalent/i18n/react';
import { Button, CheckIcon, Chip, Label, LockedButton, PreviewConfirmCard, Textarea } from '@credalent/ui';
import { useId } from 'react';
import { CONNECTOR_REASON_MAX, PRIVACY_HREF, type ConnectorView } from '../domain/connector.ts';

const row = 'flex flex-wrap items-center gap-x-6 gap-y-2.5 border-t border-border py-4';
const note = 'text-meta text-text-2';

export function IntegrationsSection({
  view,
  canEdit,
  workspace,
  locked = null,
}: {
  view: ConnectorView;
  canEdit: boolean;
  workspace: string;
  /** Why turning it on is locked by the plan (AIV-P5-070); turning it off always works. */
  locked?: string | null;
}) {
  const tc = useTranslations('integrations.connector');
  const reasonId = useId();
  const errorId = useId();
  const turn = view.enabled ? tc('turnOff') : tc('turnOn');
  return (
    <div className={row}>
      <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5">
        <h3 className="text-body font-bold text-text">{tc('name')}</h3>
        <p className={note}>{tc('description')}</p>
        {/* The same statement as the turn-on preview, so the row never says less than leaves (ADR-021 point 1). */}
        <p className={note}>
          {tc('leaves')} {tc('never')}
        </p>
        {!canEdit && <p className={note}>{tc('readOnly')}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Chip
          tone={view.enabled ? 'ok' : 'neutral'}
          icon={view.enabled ? <CheckIcon className="size-3.5 shrink-0" /> : <OffIcon />}
        >
          {view.enabled ? tc('on') : tc('off')}
        </Chip>
        {canEdit && locked && !view.enabled && (
          <LockedButton compact reason={locked}>
            {turn}
          </LockedButton>
        )}
        {canEdit && !(locked && !view.enabled) && (
          <PreviewConfirmCard
            title={view.enabled ? tc('previewOff', { workspace }) : tc('previewOn', { workspace })}
            trigger={<Button size="compact">{turn}</Button>}
            open={view.open}
            onOpenChange={view.onOpenChange}
            closeLabel={tc('close')}
            consequence={view.enabled ? tc('consequenceOff', { workspace }) : tc('consequenceOn')}
            confirmLabel={turn}
            pendingLabel={view.enabled ? tc('pendingOff') : tc('pendingOn')}
            cancelLabel={tc('cancel')}
            errorMessage={tc('failed')}
            onConfirm={view.onConfirm}
            onCancel={() => {}}
          >
            <div className="flex flex-col gap-3">
              {!view.enabled && (
                <>
                  <p>{tc('leaves')}</p>
                  <p>{tc('never')}</p>
                  <p>{tc('who', { workspace })}</p>
                </>
              )}
              <a href={PRIVACY_HREF} className="w-fit font-bold text-text underline underline-offset-2">
                {tc('privacy')}
              </a>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={reasonId}>{tc('reason')}</Label>
                <Textarea
                  id={reasonId}
                  required
                  rows={3}
                  maxLength={CONNECTOR_REASON_MAX}
                  aria-invalid={view.reasonError || undefined}
                  aria-describedby={view.reasonError ? errorId : undefined}
                  value={view.reason}
                  onChange={(event) => view.onReasonChange(event.target.value)}
                />
                {view.reasonError && (
                  <span id={errorId} role="alert" className="text-meta text-err-text">
                    {tc('reasonRequired')}
                  </span>
                )}
              </div>
            </div>
          </PreviewConfirmCard>
        )}
      </div>
    </div>
  );
}

function OffIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
    >
      <circle cx="8" cy="8" r="5.75" />
      <path d="M5 8h6" />
    </svg>
  );
}
