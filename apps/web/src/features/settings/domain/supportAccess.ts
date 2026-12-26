// The admin's side of support access (AIV-P5-060, ADR-030). Pure: no React, no I/O (ADR-003).
import type { SupportAccessStatus } from '@credalent/workspaces';

export type AccessStep = 'approve' | 'refuse' | 'end';

export type AccessRequestView = {
  id: string;
  status: SupportAccessStatus;
  /** The operator's first name and last initial (ADR-028 point 5); null when unknown. */
  who: string | null;
  reason: string;
  /** When it was asked. */
  requestedAt: Date;
  /** While waiting or granted, when it ends; over, when the clock would have. */
  until: Date;
  /** How long an approval lasts: the preview works out the end when it opens. */
  hours: number;
  /** The signed-in admin is on Credalent's team, so another admin must answer (ADR-030 point 2). */
  operatorSelf: boolean;
  workspace: string;
};

export type AccessStepController = {
  /** When an approval made from the open preview would end. */
  wouldEnd: Date;
  /** Whose preview is open. */
  open: AccessStep | null;
  onOpenChange: (step: AccessStep | null) => void;
  /** Rejects when the server refuses, so the preview stays and says nothing changed. */
  onConfirm: (step: AccessStep) => Promise<void>;
};
