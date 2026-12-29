import type { Status } from '@credalent/support';
import type { WorkspaceType } from '@credalent/workspaces';
import { z } from 'zod';

// AIV-P5-063: the console top bar's search. Pure: no I/O. The term is never put in a URL or a log (AGENTS.md 1.2).

export const CONSOLE_GROUP_MAX = 5;
/** Below this every workspace would match, at the cost of reading each. */
export const CONSOLE_TERM_MIN = 2;
export const CONSOLE_TERM_MAX = 80;
export const consoleTermSchema = z.string().max(CONSOLE_TERM_MAX);

/**
 * What a typed term is looked up as. An email address or a phone number is looked up as nothing. Three to six id
 * characters (with or without the leading "…") are also the end of a privacy request's id, as the queue shows it.
 */
export type ConsoleTerm =
  { kind: 'empty' } | { kind: 'refused' } | { kind: 'search'; name: string; idEnding: string | null };

// "@" anywhere, or seven or more digits (of any script) with no letter between them. Tested on the NFKC form, so
// full-width digits and "＠" count.
const CONTACT = /@|(?:\p{Nd}[^\p{L}\p{Nd}]*){7}/u;
const ID_ENDING = /^[0-9a-f]{3,6}$/i;

export function classifyTerm(input: string): ConsoleTerm {
  const name = input.trim();
  if (CONTACT.test(name.normalize('NFKC'))) return { kind: 'refused' };
  if (name.length < CONSOLE_TERM_MIN) return { kind: 'empty' };
  const ending = name.replace(/^(?:…|\.\.\.)\s*/, '');
  return { kind: 'search', name, idEnding: ID_ENDING.test(ending) ? ending.toLowerCase() : null };
}

export type ConsoleWorkspaceResult = { id: string; name: string; type: WorkspaceType };
export type ConsoleRequestResult =
  /** `workspaceName` is null when the request reaches several workspaces (AIV-P5-018). */
  | { kind: 'privacy'; id: string; workspaceName: string | null; ending: string }
  | { kind: 'listing'; id: string; workspaceName: string; title: string };
export type ConsoleSupportResult = {
  id: string;
  number: string;
  /** Null once the request's text was removed. */
  title: string | null;
  status: Status;
  workspaceName: string | null;
  /** On a candidate's question only: how their account id ends. */
  candidate: string | null;
};
export type ConsoleResults = {
  support: ConsoleSupportResult[];
  workspaces: ConsoleWorkspaceResult[];
  requests: ConsoleRequestResult[];
  /** Something matched that a group had no room for. */
  more: boolean;
};

export const NO_RESULTS: ConsoleResults = { workspaces: [], requests: [], support: [], more: false };

export type ConsoleSearchStatus = 'idle' | 'refused' | 'searching' | 'done' | 'error';

/** What the search box shows and does. */
export type ConsoleSearchView = {
  term: string;
  onTermChange: (term: string) => void;
  status: ConsoleSearchStatus;
  results: ConsoleResults;
  /** The results panel is shown: there is a term and Escape or a chosen result has not closed it. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
};
