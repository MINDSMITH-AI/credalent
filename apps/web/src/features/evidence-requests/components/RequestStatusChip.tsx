'use client';
// AIV-P2-163: the one evidence request status chip, on the profile, Job Evidence, Results and the Inbox: an icon and a
// word, never colour alone (DESIGN.md), and the request's next step where it has one.
// Deviations from the artboards: no artboard draws a request status chip or "Make a new link" (the ticket's
// "Deviations (not drawn)"), so it is the shared `Chip` with DESIGN.md's status rule. "Remind" is not offered: Credalent
// reminds by itself (at most twice, then Quiet) and there is no reminder a person sends.

import type { RequestState } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Chip, type ChipTone } from '@credalent/ui';
import {
  CheckCheck,
  CircleSlash,
  Clock,
  Link2,
  Mail,
  MailOpen,
  Pencil,
  TimerOff,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';

/**
 * Every state the chip shows: the module's derived ones and `notSent`, a send whose email could not be queued, which the
 * send dialog of layer (d2) of AIV-P2-163 shows with "Try again"; no stored request is ever `notSent`.
 */
export type RequestChipState = RequestState | 'notSent';

const STATE: Record<RequestChipState, { tone: ChipTone; Icon: LucideIcon }> = {
  draft: { tone: 'neutral', Icon: Pencil },
  notSent: { tone: 'warn', Icon: TriangleAlert },
  sentByEmail: { tone: 'info', Icon: Mail },
  sentByLink: { tone: 'info', Icon: Link2 },
  opened: { tone: 'info', Icon: MailOpen },
  answered: { tone: 'ok', Icon: CheckCheck },
  quiet: { tone: 'neutral', Icon: Clock },
  expired: { tone: 'warn', Icon: TimerOff },
  notDelivered: { tone: 'warn', Icon: TriangleAlert },
  closed: { tone: 'neutral', Icon: CircleSlash },
};

/** The states with a next step, and its words: a new link, the email again, the send again. */
const NEXT_STEP = { expired: 'newLink', notDelivered: 'sendAgain', notSent: 'tryAgain' } as const;
type Stepped = keyof typeof NEXT_STEP;

type RequestStatusChipProps = {
  state: RequestChipState;
  /** The next step's flow, for a state that has one: opened here, or a page that holds it. */
  action?: { onClick: () => void } | { href: string } | undefined;
};

export function RequestStatusChip({ state, action }: RequestStatusChipProps) {
  const t = useTranslations('evidenceRequests.status');
  const { tone, Icon } = STATE[state];
  const step = action && state in NEXT_STEP ? NEXT_STEP[state as Stepped] : null;
  const label = step && t(`action.${step}`);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Chip tone={tone} icon={<Icon aria-hidden="true" className="shrink-0" />}>
        {t(state)}
      </Chip>
      {label &&
        action &&
        ('href' in action ? (
          // The paths carry opaque ids, which typed routes cannot check.
          <Link href={action.href as Route} className={buttonClassName('secondary', 'compact')}>
            {label}
          </Link>
        ) : (
          <Button size="compact" onClick={action.onClick}>
            {label}
          </Button>
        ))}
    </span>
  );
}
