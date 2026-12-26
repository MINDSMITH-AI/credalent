import { Button, Card } from '@credalent/ui';
import type { Ref } from 'react';
import type { SaveFailure } from '@/features/shell/domain/saveFailure.ts';
import type { ConfirmView } from '../domain/confirm.ts';

// The confirm page of a change prepared in ChatGPT or Claude (AIV-P1-548, ADR-021 point 3c). Deviation: no artboard
// exists for it; it takes the OAuth consent page's frame (AuthPage) and type, with one primary action at the app's 44 px
// (52 px is the website's and sign-in's alone, DESIGN.md).
// The preview is the text the chat showed, word for word, so its links read as text there and here.

type ConfirmChangeProps = {
  view: ConfirmView;
  confirm: () => void;
  pending: boolean;
  /** Why the last click got no answer: the change can be tried again, or is no longer theirs to make. */
  failure: SaveFailure | null;
  messageRef?: Ref<HTMLOutputElement>;
  labels: { preview: string; result: string; confirm: string; confirming: string } & Record<SaveFailure, string>;
};

export function ConfirmChange({ view, confirm, pending, failure, messageRef, labels: l }: ConfirmChangeProps) {
  return (
    <>
      <output ref={messageRef} tabIndex={-1} className="block text-body leading-6 font-bold text-text">
        {view.message}
      </output>
      {view.summary && (
        <Card as="section" level={2} title={view.status === 'done' ? l.result : l.preview}>
          <p className="text-body leading-6 wrap-anywhere whitespace-pre-line text-text">{view.summary}</p>
        </Card>
      )}
      {failure && (
        <p role="alert" className="text-body font-bold text-err-text">
          {l[failure]}
        </p>
      )}
      {view.status === 'ready' && (
        <form action={confirm}>
          <Button type="submit" variant="primary" aria-busy={pending || undefined}>
            {pending ? l.confirming : l.confirm}
          </Button>
        </form>
      )}
    </>
  );
}
