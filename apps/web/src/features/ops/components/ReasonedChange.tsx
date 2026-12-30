'use client';

import { Button, Field, IconButton, PreviewConfirmCard, SuccessBanner, Textarea } from '@credalent/ui';
import { Fragment, type ReactNode } from 'react';

export type ReasonedChangeProps = {
  labels: {
    /** The trigger's visible word, e.g. "Approve". */
    open: string;
    /** The trigger's accessible name when it must say more than `open`, e.g. "Approve Nadia Freelance". */
    openLabel?: string;
    title: string;
    body: string;
    confirm: string;
    pending: string;
    cancel: string;
    close: string;
    failed: string;
    reason: string;
  };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Omit for a change that needs no reason: the card then has no reason field. */
  reason?: { value: string; onChange: (value: string) => void; hint: string; error?: string | undefined };
  canConfirm: boolean;
  /** Resolves to `false` for a refusal the form already explained (the card then stays open); a rejection also counts as one. */
  onConfirm: () => Promise<void | boolean>;
  /** "compact" in a table row, so the row keeps its height. */
  size?: 'compact';
  /** The success message once confirmed; null before. */
  done: ReactNode;
  /** An icon for the trigger: it then shows the icon alone, `open` as its tooltip and `openLabel` as its name. `primary` is then ignored: only for secondary actions in a crowded row. */
  icon?: ReactNode;
  /** An icon before the trigger's word (a plus on "Add a feature"); ignored with `icon`. */
  leadingIcon?: ReactNode;
  /** The trigger is the view's one primary action (AIV-P2-049 "Review and publish"); secondary otherwise. */
  primary?: boolean;
  /** Shown in place of the trigger and its card when the change cannot be offered now. */
  instead?: ReactNode;
  /** Places the control elsewhere, e.g. among a page header's actions, leaving the success notice after it. */
  renderControl?: (control: ReactNode) => ReactNode;
  /** More preview after the body, e.g. a diff (AIV-P2-049). */
  children?: ReactNode;
};

// Deviation: the reason field sits inside the shared preview-confirm card, which the artboards do not draw.
// The trigger's accessible name starts with its visible word (WCAG 2.5.3); the card has one primary button, Confirm.
/**
 * An operator's change on the shared preview-confirm card (AIV-P2-037, AIV-P2-039): what will happen, a required reason
 * when the change needs one, and Confirm, which stays disabled until the reason is long enough.
 */
export function ReasonedChange({
  labels,
  open,
  onOpenChange,
  reason,
  canConfirm,
  onConfirm,
  done,
  primary = false,
  size,
  icon,
  leadingIcon,
  children,
  instead,
  renderControl,
}: ReasonedChangeProps) {
  const card = instead ?? (
    <PreviewConfirmCard
      title={labels.title}
      trigger={
        icon ? (
          <IconButton label={labels.open} aria-label={labels.openLabel} icon={icon} />
        ) : (
          // openLabel starts with the visible word (WCAG 2.5.3) and tells rows of "Approve" apart.
          <Button
            {...(size && { size })}
            className="self-start"
            variant={primary ? 'primary' : 'secondary'}
            aria-label={labels.openLabel}
          >
            {leadingIcon}
            {labels.open}
          </Button>
        )
      }
      open={open}
      onOpenChange={onOpenChange}
      closeLabel={labels.close}
      confirmLabel={labels.confirm}
      pendingLabel={labels.pending}
      cancelLabel={labels.cancel}
      errorMessage={labels.failed}
      confirmDisabled={!canConfirm}
      onConfirm={onConfirm}
      onCancel={() => {}}
    >
      <p>{labels.body}</p>
      {children}
      {reason && (
        <Field className="mt-4" label={labels.reason} help={reason.hint} error={reason.error}>
          {(control) => (
            <Textarea
              {...control}
              required
              maxLength={500}
              rows={3}
              value={reason.value}
              onChange={(e) => reason.onChange(e.target.value)}
            />
          )}
        </Field>
      )}
    </PreviewConfirmCard>
  );
  // With `renderControl` the notice is its sibling in the page's own column; without, the two stack where the control is.
  const Stack = renderControl ? Fragment : 'div';
  return (
    <Stack {...(!renderControl && { className: 'flex flex-col gap-3' })}>
      {renderControl ? renderControl(card) : card}
      <SuccessBanner>{done}</SuccessBanner>
    </Stack>
  );
}
