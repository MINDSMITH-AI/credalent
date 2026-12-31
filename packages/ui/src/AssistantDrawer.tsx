'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useId, useRef, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import { CloseIcon } from './CloseIcon.tsx';
import { Input, Label } from './Field.tsx';

export type AssistantDrawerProps = {
  /** "Credalent assistant". */
  title: ReactNode;
  /** "Context: Senior AI Engineer, 64 candidates". */
  context: ReactNode;
  /** "Ask about what is on this page". */
  inputLabel: string;
  /** "Ask". */
  askLabel: string;
  closeLabel: string;
  /** Called with the trimmed question; empty questions are ignored. */
  onAsk: (question: string) => void;
  /** The opener ("Ask Credalent"); focus returns to it on close. */
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Questions the page can answer; choosing one asks it. Drawn in the assistant's violet, above `children`. */
  suggestions?: { title: ReactNode; questions: readonly string[] };
  /** Answers and previews go here. */
  children?: ReactNode;
};

// It is a floating chat window at the bottom corner, over the page. Below lg it is modal: focus stays in it and the
// page is hidden from assistive tech. From lg up it is not, so the page stays readable beside it. 64rem is Tailwind's lg.
// shortcut: the window is a fixed 32rem tall from sm up (clamped by styles.css), no resize or drag; add it if recruiters ask.
const covers = '(width < 64rem)';
const subscribe = (onChange: () => void) => {
  const query = matchMedia(covers);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

// From lg up it is non-modal on purpose: the assistant talks about the page under it, so the recruiter must keep
// reading, scrolling and selecting that page while it is open. Radix still closes it on Escape, returns focus to the
// trigger and names it by its title. Keyboard path: Tab off either end of the drawer goes to the opener ("Ask Credalent"),
// from where Tab carries on through the page, and pressing the opener again comes back to the question field.
export function AssistantDrawer({
  title,
  context,
  inputLabel,
  askLabel,
  closeLabel,
  onAsk,
  trigger,
  suggestions,
  children,
  ...root
}: AssistantDrawerProps) {
  const inputId = useId();
  const modal = useSyncExternalStore(
    subscribe,
    () => matchMedia(covers).matches,
    () => false,
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const askRef = useRef<HTMLButtonElement>(null);
  const ask = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const question = String(new FormData(e.currentTarget).get('question') ?? '').trim();
    if (!question) return;
    onAsk(question);
    e.currentTarget.reset();
  };
  return (
    <DialogPrimitive.Root modal={modal} {...root}>
      {trigger && (
        <DialogPrimitive.Trigger
          asChild
          ref={triggerRef}
          // Re-entry: pressing the opener while the drawer is open takes you back into it instead of closing it.
          onClick={(e) => {
            if (e.currentTarget.dataset['state'] !== 'open') return;
            e.preventDefault();
            document.getElementById(inputId)?.focus();
          }}
        >
          {trigger}
        </DialogPrimitive.Trigger>
      )}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          data-assistant-drawer=""
          // Working on the page must not dismiss the drawer; only Escape and the close button do.
          onInteractOutside={(e) => e.preventDefault()}
          // Open on the question field, not the close button: the recruiter opens the assistant to type.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            document.getElementById(inputId)?.focus();
          }}
          // Radix's focus scope always loops Tab inside; beside the page, leaving either end goes to the opener instead.
          // Without an opener (a controlled drawer) the loop stays, and Escape is the way out.
          onKeyDown={(e) => {
            if (modal || e.key !== 'Tab' || !triggerRef.current) return;
            if (e.target !== (e.shiftKey ? closeRef.current : askRef.current)) return;
            e.preventDefault();
            triggerRef.current.focus();
          }}
          className="fixed inset-x-4 top-24 bottom-20 z-40 flex flex-col sm:inset-x-auto sm:end-4 sm:top-auto sm:h-128 sm:w-96 overflow-hidden rounded-card border border-border bg-surface-raised shadow-pop transition-opacity duration-motion ease-case starting:opacity-0 motion-reduce:transition-none"
        >
          <div className="flex items-center justify-between gap-2 border-b border-ai-border bg-ai-bg p-4">
            <DialogPrimitive.Title className="font-display text-section text-ai-text">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button ref={closeRef} variant="ghost" size="iconOnly" aria-label={closeLabel}>
                <CloseIcon />
              </Button>
            </DialogPrimitive.Close>
          </div>
          {/* relative: holds the answers' screen-reader-only text, which else stretched the window itself past its foot
              and let the browser scroll the question box away (AIV-P1-788). */}
          <div className="relative flex-1 overflow-y-auto p-4">
            <DialogPrimitive.Description className="text-meta text-text-2">{context}</DialogPrimitive.Description>
            {suggestions && (
              <div className="mt-4 flex flex-col gap-2">
                <h3 className="text-meta font-bold text-text-2">{suggestions.title}</h3>
                {suggestions.questions.map((question) => (
                  <button
                    key={question}
                    type="button"
                    onClick={() => onAsk(question)}
                    className="min-h-11 cursor-pointer rounded-control border border-ai-border bg-ai-bg px-3 py-2 text-start text-label font-bold text-ai-text focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    {question}
                  </button>
                ))}
              </div>
            )}
            {children && <div className="mt-4">{children}</div>}
          </div>
          <form className="border-t border-border p-4" onSubmit={ask}>
            <Label htmlFor={inputId}>{inputLabel}</Label>
            <div className="mt-1 flex gap-2">
              <Input id={inputId} name="question" autoComplete="off" />
              <Button ref={askRef} type="submit">
                {askLabel}
              </Button>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
