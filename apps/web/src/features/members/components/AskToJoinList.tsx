import { Button, Card } from '@credalent/ui';
import type { AskOffer, AskResult } from '../domain/join.ts';

export type AskToJoinLabels = {
  list: string;
  lead: string;
  sending: string;
  errors: Record<Exclude<AskResult['error'], null>, string>;
};

type Props = {
  offers: AskOffer[];
  /** The workspace being asked now. */
  asking: string | null;
  pending: boolean;
  error: AskResult['error'];
  onAsk: (workspaceId: string) => void;
  labels: AskToJoinLabels;
};

/**
 * "Ask to join Meridian Talent" on the no-workspace page (AIV-P2-218). No artboard draws it. "Create workspace" stays the
 * page's primary button, so asking is a secondary one.
 */
export function AskToJoinList({ offers, asking, pending, error, onAsk, labels }: Props) {
  return (
    <Card as="section" aria-label={labels.list} contentClassName="flex flex-col gap-3">
      {offers.some((offer) => !offer.waiting) && <p className="text-body text-text-2">{labels.lead}</p>}
      <ul className="flex flex-col gap-3">
        {offers.map((offer) => (
          <li key={offer.workspaceId}>
            {/* Mounted with the button, so a screen reader hears the change when it fills. */}
            <output className="block text-body font-bold text-text">{offer.waiting && offer.waitingText}</output>
            {!offer.waiting && (
              <Button
                disabled={pending}
                onClick={() => onAsk(offer.workspaceId)}
                className="max-w-full whitespace-normal"
              >
                {asking === offer.workspaceId ? labels.sending : offer.ask}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-body text-err-text">
          {labels.errors[error]}
        </p>
      )}
    </Card>
  );
}
