'use client';

import {
  Children,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Button } from './Button.tsx';
import { Chip } from './Chip.tsx';
import { cx } from './cx.ts';
import { Dialog, DialogFooter, type DialogProps } from './Dialog.tsx';

// AGENTS.md 1.5: every proposed change is shown first and applied only by Confirm. The card never performs the
// action; it emits onConfirm, onEdit and onCancel. All labels come from i18n through props.
export type PreviewConfirmProps = {
  /** "Preview: move Sara Al Qahtani to Round 2". */
  title: ReactNode;
  /** The body: current versus proposed state, or "Not sent yet" plus options such as a follow-up checkbox. */
  children?: ReactNode;
  /** What happens once confirmed, e.g. "Sara gets an interview invitation." */
  consequence?: ReactNode;
  /** "Confirm move", "Send 3 requests". */
  confirmLabel: string;
  /** Shown on the Confirm button while onConfirm runs, e.g. "Moving…". */
  pendingLabel: string;
  /** Keeps Confirm disabled until the body is complete, e.g. a required reason (never set it while pending). */
  confirmDisabled?: boolean;
  /** Omit to hide Edit. */
  editLabel?: string;
  /** A link beside Confirm, such as "See what Sara will see" (the Candidate artboard); it changes nothing. */
  secondaryAction?: ReactNode;
  cancelLabel: string;
  /** Shown when onConfirm rejects: "That did not go through. Nothing was changed." */
  errorMessage: ReactNode;
  /**
   * The only path that applies the change. Called at most once until it rejects; after it resolves the preview stays
   * pending until the caller closes or replaces it. It must settle: reject on a timeout, or the preview cannot be
   * dismissed. Resolving to `false` means nothing was tried (the body is not complete, such as a required reason left
   * empty, which the caller now shows): the card is ready again at once, with no error (AIV-P1-172).
   */
  onConfirm: () => unknown;
  onEdit?: () => void;
  onCancel: () => void;
  /** "Suggested by Credalent" on the assistant's proposals: the violet ai chip above the body (credalent-blue PreviewConfirm). */
  suggestedLabel?: string;
};

// A reused card starts fresh on each opening: `active` turning on clears the state, rearm() clears the guard.
function usePreviewConfirm(onConfirm: () => unknown, active = true) {
  const busy = useRef(false); // a ref, not state: two clicks in one tick both see the state from before
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    if (active) {
      setPending(false);
      setFailed(false);
    }
  }
  const rearm = () => {
    busy.current = false;
  };
  const confirm = async () => {
    if (busy.current) return; // SAFETY: see "Scenario: Only Confirm applies the change, once"
    busy.current = true;
    setPending(true);
    setFailed(false);
    try {
      // shortcut: callers must reject on timeout; otherwise the card stays pending and cannot be dismissed. Add a
      // timeout here if a caller cannot guarantee one.
      // Stays pending on success, so the change cannot be sent twice; the caller closes or replaces the card.
      if ((await onConfirm()) === false) {
        busy.current = false;
        setPending(false);
      }
    } catch {
      busy.current = false;
      setPending(false);
      setFailed(true);
    }
  };
  return { pending, failed, confirm, rearm };
}

/** How soon a second tap still belongs to the first: the usual double-click time. */
const DOUBLE_TAP_MS = 500;

/**
 * One gesture, one step (AIV-P1-767). A card may preview on the first press and apply on the second, on one button, and
 * a preview can answer before the gesture ends: its second click, or a held key's repeat, is never the confirmation.
 * The browser counts the clicks of a mouse (and Chromium of a finger) and marks a key's repeats. WebKit counts each tap
 * as the first, so a tap, and only a tap, is also measured against the one before.
 */
function useOnePress(press: () => void) {
  const touch = useRef(false);
  const lastTap = useRef(-Infinity);
  return {
    onPointerDown: (e: PointerEvent) => {
      touch.current = e.pointerType === 'touch';
    },
    onKeyDown: (e: KeyboardEvent) => {
      touch.current = false;
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    },
    onClick: (e: MouseEvent) => {
      const tappedAgain = touch.current && e.timeStamp - lastTap.current < DOUBLE_TAP_MS;
      if (touch.current) lastTap.current = e.timeStamp;
      if (e.detail <= 1 && !tappedAgain) press();
    },
  };
}

type BodyProps = Omit<PreviewConfirmProps, 'title' | 'onConfirm'> & {
  pending: boolean;
  failed: boolean;
  confirm: () => void;
  cancelRef?: RefObject<HTMLButtonElement | null>;
  /** In a Dialog: the consequence, a failure and the buttons stay in view while a long preview scrolls. */
  pinned?: boolean;
};

function PreviewBody({ cancelRef, pinned, ...p }: BodyProps) {
  const onePress = useOnePress(p.confirm);
  // Not `disabled` while pending: disabling the focused button drops focus to <body>, outside the dialog.
  // The guard in usePreviewConfirm makes extra presses no-ops; the label and aria-busy show the state.
  const confirm = (
    <Button
      variant="primary"
      aria-busy={p.pending || undefined}
      disabled={!p.pending && p.confirmDisabled}
      {...onePress}
    >
      {p.pending ? p.pendingLabel : p.confirmLabel}
    </Button>
  );
  const others = (
    <>
      {p.editLabel && p.onEdit && (
        <Button disabled={p.pending} onClick={p.onEdit}>
          {p.editLabel}
        </Button>
      )}
      {p.secondaryAction}
    </>
  );
  const cancel = (
    <Button ref={cancelRef} variant="ghost" disabled={p.pending} onClick={p.onCancel}>
      {p.cancelLabel}
    </Button>
  );
  const actions = (
    <>
      {p.consequence && <p className="mt-3 text-body text-text-2">{p.consequence}</p>}
      {p.failed && (
        <p
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-control border border-err-border bg-err-bg p-3 text-body text-err-text"
        >
          <AlertIcon />
          {p.errorMessage}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {/* Design system order, in the dialog and the banner: the action, then Edit, then Cancel. */}
        {confirm}
        {others}
        {cancel}
      </div>
    </>
  );
  return (
    <>
      {p.suggestedLabel && (
        <Chip tone="ai" icon={<SparkleIcon />} className={cx('mb-3', pinned && 'mt-1')}>
          {p.suggestedLabel}
        </Chip>
      )}
      {p.children && <div className={cx('text-body text-text', pinned && 'mb-4')}>{p.children}</div>}
      {pinned ? (
        <DialogFooter>
          <div className="w-full *:first:mt-0">{actions}</div>
        </DialogFooter>
      ) : (
        actions
      )}
    </>
  );
}

export type PreviewConfirmCardProps = PreviewConfirmProps & {
  open: boolean;
  /** Opens from the trigger; closing (Cancel, Escape, close button, outside click) also calls onCancel. */
  onOpenChange: (open: boolean) => void;
  /** The opener; focus returns to it on close. */
  trigger?: ReactNode;
  /** Without a trigger (assistant, bulk bar), return focus here: preventDefault, then focus the opener. */
  onCloseAutoFocus?: DialogProps['onCloseAutoFocus'];
  /** Accessible name of the dialog's close button. */
  closeLabel: string;
};

/**
 * The preview in a Dialog, for assistant and bulk actions. Controlled, so it can refuse to close while onConfirm
 * runs; close it yourself (open=false) once onConfirm resolves. Initial focus lands on Cancel, never on Confirm.
 */
export function PreviewConfirmCard({
  title,
  onConfirm,
  open,
  onOpenChange,
  trigger,
  onCloseAutoFocus,
  closeLabel,
  onCancel,
  ...body
}: PreviewConfirmCardProps) {
  const { rearm, ...state } = usePreviewConfirm(onConfirm, open);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const requestClose = () => {
    if (state.pending) return; // the change may still land; cancelling now would be a false promise
    onCancel();
    onOpenChange(false);
  };
  return (
    <Dialog
      title={title}
      closeLabel={closeLabel}
      closeDisabled={state.pending}
      trigger={trigger}
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : requestClose())}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        rearm();
        cancelRef.current?.focus();
      }}
      {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
    >
      <PreviewBody {...body} {...state} onCancel={requestClose} cancelRef={cancelRef} pinned />
    </Dialog>
  );
}

/**
 * The inline preview (Inbox, Candidates, Candidate): a region named by its title, an h3 unless `level` says 2 (a page
 * with no h2 above it, such as a job's ranking); Escape cancels. Cancel and Escape return focus to the element that had
 * it when the preview opened, if it is still on the page (AIV-P1-168). After onConfirm resolves it stays pending until
 * the caller replaces it, usually with a SuccessBanner message.
 */
export function PreviewBanner({
  title,
  level = 3,
  onConfirm,
  onCancel,
  ...body
}: PreviewConfirmProps & { level?: 2 | 3 }) {
  const Heading = level === 2 ? 'h2' : 'h3';
  const state = usePreviewConfirm(onConfirm);
  const id = useId();
  // Read at first render, before a child's ref moves focus into the card.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement));
  const cancel = () => {
    if (state.pending) return;
    onCancel();
    // SAFETY: see "Cancel and Escape return focus to the opener" (WCAG 2.4.3); a replaced opener is left to the caller.
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  };
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape bubbles up from the controls inside; the region itself takes no input
    <section
      aria-labelledby={id}
      className="rounded-card border border-border-strong bg-surface-raised p-4 shadow-1"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.stopPropagation(); // one Escape cancels this preview, not also a layer around it
        cancel();
      }}
    >
      <Heading id={id} className="mb-2 text-card text-text">
        {title}
      </Heading>
      <PreviewBody {...body} {...state} onCancel={cancel} />
    </section>
  );
}

export type SuccessBannerProps = { children?: ReactNode };

/**
 * After a confirmed change: "2 evidence requests sent. …". Mount it empty with the page and pass the message after
 * the confirm: a status region that mounts with its text already in it is often not announced.
 */
export function SuccessBanner({ children }: SuccessBannerProps) {
  // `{a && x}{b && y}` arrives as [false, false], which is truthy: only children that render count (AIV-P1-165).
  const filled = Children.toArray(children).some((child) => child !== '');
  return (
    <output
      className={
        filled
          ? 'flex items-start gap-2 rounded-card border border-ok-border bg-ok-bg p-4 text-body text-ok-text'
          : // Out of the flow, still in the page for screen readers: an empty region must not add a flex gap (AIV-P1-497).
            'sr-only'
      }
    >
      {filled && (
        <>
          <CheckIcon />
          <span>{children}</span>
        </>
      )}
    </output>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="mt-0.5 size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  );
}

function SparkleIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
      <path d="M19 15v4M17 17h4" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="mt-0.5 size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 4.75v4M8 11v.25" />
    </svg>
  );
}
