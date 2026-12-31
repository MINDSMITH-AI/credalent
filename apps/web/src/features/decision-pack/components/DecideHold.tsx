'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Label, PreviewBanner, SegmentedControl, Textarea } from '@credalent/ui';
import { useId } from 'react';
import { NOTE_MAX, type FinalDecision, type HoldView, type PackPage } from '../domain/pack.ts';
import { roundLabels } from './RecordDecisions.tsx';

// AIV-P1-515: "Decide the holds", between the recorded decisions and "Record the hire". The R-Pack artboard does not
// draw it; it follows "Record the hire": one button per held member, then the shared preview-confirm banner with the
// choice (nothing chosen at first) and a required reason for the audit trail (AGENTS.md 1.5).

export function HoldSection({
  pack,
  hold,
  names,
}: {
  pack: PackPage;
  hold: HoldView;
  names: ReadonlyMap<string, string>;
}) {
  const t = useTranslations('decisionPack.holds');
  const tRecord = useTranslations('decisionPack.record');
  const { advance } = roundLabels(tRecord, useTranslations('interviews'), pack.nextRound);
  const reasonId = useId();
  const choiceErrorId = useId();
  const held = pack.members.filter((m) => m.decision === 'hold');
  if (!held.length || !pack.mayDecide) return null;
  return (
    <section aria-labelledby="hold-title">
      <Card>
        <div className="flex flex-col gap-3">
          <h3 id="hold-title" className="font-display text-card text-text">
            {t('title')}
          </h3>
          <ul className="flex flex-col divide-y divide-border">
            {held.map((m) => {
              const name = names.get(m.candidateId) ?? '';
              return (
                <li key={m.candidateId} className="py-3">
                  {hold.choosing === m.candidateId ? (
                    <PreviewBanner
                      title={t('preview.title', { name })}
                      consequence={t('preview.consequence')}
                      confirmLabel={t('preview.confirm')}
                      pendingLabel={t('preview.pending')}
                      cancelLabel={t('preview.cancel')}
                      errorMessage={
                        hold.error === 'hired'
                          ? tRecord('preview.hired')
                          : t(hold.error === 'not_held' ? 'preview.notHeld' : 'preview.failed')
                      }
                      onConfirm={hold.onConfirm}
                      onCancel={hold.onCancel}
                    >
                      <div className="flex flex-col gap-3">
                        <SegmentedControl
                          legend={tRecord('legend', { name })}
                          options={[
                            { value: 'advance', label: advance },
                            ...(m.mayHire ? [{ value: 'hire', label: tRecord('options.hire') }] : []),
                            { value: 'do_not_advance', label: tRecord('options.do_not_advance') },
                          ]}
                          value={hold.choice ?? ''}
                          onValueChange={(value) => hold.onChoose(value as FinalDecision)}
                          aria-invalid={hold.missing.choice}
                          {...(hold.missing.choice && { 'aria-describedby': choiceErrorId })}
                        />
                        {hold.choice === 'hire' && <p className="text-meta text-text-2">{tRecord('preview.hire')}</p>}
                        {hold.missing.choice && (
                          <span id={choiceErrorId} role="alert" className="text-meta text-err-text">
                            {tRecord('choose', { name })}
                          </span>
                        )}
                        <div className="flex flex-col gap-2">
                          <Label htmlFor={reasonId}>{tRecord('preview.reason', { name })}</Label>
                          <Textarea
                            id={reasonId}
                            required
                            rows={2}
                            maxLength={NOTE_MAX}
                            aria-invalid={hold.missing.reason || undefined}
                            aria-describedby={hold.missing.reason ? `${reasonId}-error` : undefined}
                            value={hold.reason}
                            onChange={(event) => hold.onReasonChange(event.target.value)}
                          />
                          {hold.missing.reason && (
                            <span id={`${reasonId}-error`} role="alert" className="text-meta text-err-text">
                              {tRecord('preview.reasonRequired', { name })}
                            </span>
                          )}
                        </div>
                      </div>
                    </PreviewBanner>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="font-bold">{name}</span>
                      <Button
                        size="compact"
                        aria-label={t('openLabel', { name })}
                        onClick={() => hold.onOpen(m.candidateId)}
                      >
                        {t('open')}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </Card>
    </section>
  );
}
