'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { EvidencePolicy } from '@credalent/jobs';
import { Button, Card, Checkbox, Dialog, DialogFooter } from '@credalent/ui';
import { isLocked, NEVER_ASKED, POLICY_KINDS, type PolicyView } from '../domain/policy.ts';

/**
 * The workspace's evidence policy (AIV-P1-559): which kinds of evidence it asks for by default and which it never asks
 * for. Proprietary code and confidential material are never asked for by anyone (AIV-P1-561), so they are always listed
 * and cannot be unticked. Nothing here changes a ranking or a score.
 */
export function PolicySection({
  policy,
  canManage,
  controller,
}: {
  /** The policy as saved. */
  policy: EvidencePolicy;
  canManage: boolean;
  controller: PolicyView;
}) {
  const t = useTranslations('workspaceLibrary.policy');
  const tc = useTranslations('workspaceLibrary.close');
  const tForm = useTranslations('forms');
  const names = (kinds: readonly string[]) =>
    kinds.length ? kinds.map((k) => t(`kinds.${k}` as 'kinds.cv')).join(', ') : t('none');
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col gap-4">
      <p className="-mt-2 text-body text-text-2">{t('lead')}</p>
      <dl className="grid gap-3 sm:grid-cols-[14rem_1fr]">
        <dt className="text-label text-text">{t('asked')}</dt>
        <dd className="text-body text-text">{names(policy.askByDefault)}</dd>
        <dt className="text-label text-text">{t('refused')}</dt>
        <dd className="text-body text-text">{names(policy.neverAsk)}</dd>
      </dl>
      {canManage && (
        <div>
          <Button onClick={controller.onOpen}>{t('edit')}</Button>
        </div>
      )}
      <Dialog
        open={controller.open}
        onOpenChange={(open) => !open && controller.onClose()}
        title={t('dialogTitle')}
        description={t('dialogLead')}
        closeLabel={tc('label')}
        closeDisabled={controller.pending}
      >
        <div className="flex flex-col gap-5">
          {(['askByDefault', 'neverAsk'] as const).map((side) => (
            <fieldset key={side} className="flex flex-col gap-1">
              <legend className="mb-1 text-label text-text">{t(side === 'askByDefault' ? 'asked' : 'refused')}</legend>
              {[...(side === 'neverAsk' ? NEVER_ASKED : []), ...POLICY_KINDS].map((kind) => (
                <Checkbox
                  key={kind}
                  label={t(`kinds.${kind}` as 'kinds.cv')}
                  checked={controller.policy[side].includes(kind as never)}
                  disabled={side === 'neverAsk' && isLocked(kind)}
                  onChange={(event) => controller.onToggle(side, kind, event.target.checked)}
                />
              ))}
            </fieldset>
          ))}
        </div>
        <DialogFooter
          cancel={<Button onClick={controller.onClose}>{t('cancel')}</Button>}
          main={
            <Button variant="primary" disabled={controller.pending} onClick={() => void controller.onSave()}>
              {controller.pending ? t('saving') : tForm('save')}
            </Button>
          }
        >
          {controller.error && (
            <p role="alert" className="w-full text-body font-bold text-err-text">
              {t(`errors.${controller.error}` as 'errors.failed')}
            </p>
          )}
        </DialogFooter>
      </Dialog>
    </Card>
  );
}
