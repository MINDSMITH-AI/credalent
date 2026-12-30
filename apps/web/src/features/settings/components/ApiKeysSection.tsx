'use client';
// AIV-P2-171: the "API keys" row under Settings, Integrations, in the pattern of the ChatGPT and Claude row above it.
// Deviation: R-Settings.dc.html and Settings.dc.html draw no key row; its copy and states are the ticket's.

import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, DialogFooter, Field, Input, LockedButton, PreviewConfirmCard } from '@credalent/ui';
import { useRef } from 'react';
import { API_KEY_NAME_MAX, type ApiKeyRow, type ApiKeysView } from '../domain/apiKeys.ts';

const note = 'text-meta text-text-2';
// One function for every render, so React calls it on mount only and "Copy" keeps focus when "Copied." redraws.
const focusOnMount = (input: HTMLInputElement | null) => input?.focus();

export function ApiKeysSection({
  view,
  rows,
  canEdit,
  locked = null,
}: {
  view: ApiKeysView;
  rows: ApiKeyRow[];
  canEdit: boolean;
  /** Why creating a key is locked by the plan (AIV-P5-070); revoking always works. */
  locked?: string | null;
}) {
  const t = useTranslations('integrations.apiKeys');
  const createRef = useRef<HTMLButtonElement>(null);
  // Set by a confirmed revoke: its row and button are gone, so focus goes to "Create key" instead.
  const revoked = useRef(false);
  return (
    <div className="flex flex-col gap-3 border-t border-border py-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-1">
          <h3 className="text-body font-bold text-text">{t('name')}</h3>
          <p className={note}>{t('description')}</p>
          {!canEdit && <p className={note}>{t('readOnly')}</p>}
        </div>
        {canEdit &&
          (locked ? (
            <LockedButton compact reason={locked}>
              {t('create')}
            </LockedButton>
          ) : (
            <Button ref={createRef} size="compact" onClick={() => view.onCreateOpenChange(true)}>
              {t('create')}
            </Button>
          ))}
      </div>
      {rows.length === 0 ? (
        <p className={note}>{t('empty')}</p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((key) => (
            <li key={key.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border py-3">
              <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-1">
                <span className="text-body wrap-anywhere text-text">{key.name}</span>
                <span className={note}>
                  {key.createdBy
                    ? t('createdBy', { person: key.createdBy, date: key.createdOn })
                    : t('createdOn', { date: key.createdOn })}
                  {' · '}
                  {key.lastUsedOn ? t('lastUsed', { date: key.lastUsedOn }) : t('neverUsed')}
                </span>
              </div>
              {canEdit && (
                <Button
                  size="compact"
                  aria-label={t('revokeNamed', { name: key.name })}
                  onClick={() => {
                    revoked.current = false;
                    view.onRevoke(key);
                  }}
                >
                  {t('revoke')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <>
          <Dialog
            title={view.created ? t('createdTitle') : t('createTitle')}
            closeLabel={t('close')}
            closeDisabled={view.pending}
            open={view.createOpen}
            onOpenChange={view.onCreateOpenChange}
          >
            {view.created ? <CreatedKey view={view} created={view.created} /> : <CreateForm view={view} />}
          </Dialog>
          <PreviewConfirmCard
            title={t('previewRevoke', { name: view.revoking?.name ?? '' })}
            open={view.revoking !== null}
            onOpenChange={(open) => {
              if (!open) view.onRevokeClose();
            }}
            onCloseAutoFocus={(event) => {
              if (!revoked.current) return;
              event.preventDefault();
              createRef.current?.focus();
            }}
            closeLabel={t('close')}
            consequence={t('consequence')}
            confirmLabel={t('confirmRevoke')}
            pendingLabel={t('revoking')}
            cancelLabel={t('cancel')}
            errorMessage={t('revokeFailed')}
            onConfirm={async () => {
              await view.onConfirmRevoke();
              revoked.current = true;
            }}
            onCancel={() => {}}
          />
        </>
      )}
    </div>
  );
}

function CreateForm({ view }: { view: ApiKeysView }) {
  const t = useTranslations('integrations.apiKeys');
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        view.onCreate();
      }}
    >
      <Field label={t('nameLabel')} help={t('nameHelp')} error={view.nameError ? t('nameRequired') : undefined}>
        {(control) => (
          <Input
            {...control}
            required
            maxLength={API_KEY_NAME_MAX}
            value={view.name}
            onChange={(event) => view.onNameChange(event.target.value)}
          />
        )}
      </Field>
      <DialogFooter
        cancel={
          <Button variant="ghost" disabled={view.pending} onClick={() => view.onCreateOpenChange(false)}>
            {t('cancel')}
          </Button>
        }
        main={
          <Button type="submit" variant="primary" aria-busy={view.pending || undefined}>
            {view.pending ? t('creating') : t('create')}
          </Button>
        }
      >
        {view.failed && (
          <p role="alert" className="w-full text-meta font-bold text-err-text">
            {t('createFailed')}
          </p>
        )}
      </DialogFooter>
    </form>
  );
}

function CreatedKey({ view, created }: { view: ApiKeysView; created: string }) {
  const t = useTranslations('integrations.apiKeys');
  return (
    <div className="flex flex-col gap-4">
      <Field label={t('keyLabel')} help={t('once')}>
        {(control) => (
          <Input
            {...control}
            readOnly
            // The form's submit button, which had focus, is gone.
            ref={focusOnMount}
            dir="ltr"
            className="font-mono"
            value={created}
            onFocus={(event) => event.target.select()}
          />
        )}
      </Field>
      <output className={note}>{view.copied === null ? '' : view.copied ? t('copied') : t('copyFailed')}</output>
      <DialogFooter
        cancel={
          <Button variant="ghost" onClick={() => view.onCreateOpenChange(false)}>
            {t('done')}
          </Button>
        }
        main={
          <Button variant="primary" onClick={view.onCopy}>
            {t('copy')}
          </Button>
        }
      />
    </div>
  );
}
