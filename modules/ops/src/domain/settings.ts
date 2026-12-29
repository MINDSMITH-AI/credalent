// Platform settings the operators change from the console (AIV-P2-039, ADR-012 point 9). Pure: no I/O.
import { z } from 'zod';

/** While the pilot runs, a new sign-up's workspace waits for an operator unless the setting is turned off. */
export const DEFAULT_APPROVAL_REQUIRED = true;

/** An operator's reason for changing a setting: at least this many characters once trimmed. */
export const MIN_REASON_LENGTH = 10;

/**
 * The scoring quality alert lines (AIV-P5-024): a workspace is flagged for a person to look at when agreement is below
 * `agreementMin` percent, overrides are above `overridesMax` percent, or a month has more than `disputesMax` authorship
 * disputes (stored, not checked until there is a dispute flow). Nothing changes a score.
 */
export const alertLinesSchema = z.strictObject({
  agreementMin: z.int().min(0).max(100),
  overridesMax: z.int().min(0).max(100),
  disputesMax: z.int().min(0).max(1000),
});
export type AlertLines = z.infer<typeof alertLinesSchema>;
/** Some of the lines, as a parsed partial input gives them. */
export type AlertLineChanges = { [K in keyof AlertLines]?: AlertLines[K] | undefined };
export const DEFAULT_ALERT_LINES: AlertLines = { agreementMin: 70, overridesMax: 25, disputesMax: 2 };

const MESSAGES = {
  reason_required: 'Give a reason of at least 10 characters.',
  unchanged: 'The setting already has this value.',
} as const;

export type OpsErrorCode = keyof typeof MESSAGES;

/** A refused settings change. */
export class OpsError extends Error {
  readonly code: OpsErrorCode;
  constructor(code: OpsErrorCode) {
    super(MESSAGES[code]);
    this.name = 'OpsError';
    this.code = code;
  }
}
