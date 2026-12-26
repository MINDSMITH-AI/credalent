// The mcp feature's API for other features (ADR-003). Server only: the tools open the database.
import 'server-only';
import { chooseForInterview, sendInterviewInvitation } from './services/interviews.ts';
import { requestEvidence } from './services/requestEvidence.ts';

/** The tools whose change only a person confirms, on Credalent's confirm page (AIV-P1-548, ADR-021 point 3c). */
export const personTools = [requestEvidence, chooseForInterview, sendInterviewInvitation];
