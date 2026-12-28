import type { WorkspaceType } from '@credalent/workspaces';
import { z } from 'zod';

// AIV-P5-063: the console top bar's search. Pure: no I/O. The term is never put in a URL or a log (AGENTS.md 1.2).

export const CONSOLE_GROUP_MAX = 5;
export const CONSOLE_TERM_MAX = 80;
export const consoleTermSchema = z.string().max(CONSOLE_TERM_MAX);

/**
 * What a typed term is looked up as. An email address or a phone number is looked up as nothing. Three to six id
 * characters (with or without the leading "…") are also the end of a candidate record id.
 */
export type ConsoleTerm =
  { kind: 'empty' } | { kind: 'refused' } | { kind: 'search'; name: string; idEnding: string | null };

// "@" anywhere, or seven or more digits with only phone punctuation between them.
const CONTACT = /@|(?:\d[\s().+-]*){7}/;
const ID_ENDING = /^[0-9a-f]{3,6}$/i;

export function classifyTerm(input: string): ConsoleTerm {
  const name = input.trim();
  if (!name) return { kind: 'empty' };
  if (CONTACT.test(name)) return { kind: 'refused' };
  const ending = name.replace(/^(?:…|\.\.\.)\s*/, '');
  return { kind: 'search', name, idEnding: ID_ENDING.test(ending) ? ending.toLowerCase() : null };
}

export type ConsoleWorkspaceResult = { id: string; name: string; type: WorkspaceType };
export type ConsoleRequestResult =
  | { kind: 'privacy'; id: string; workspaceName: string; ending: string }
  | { kind: 'listing'; id: string; workspaceName: string; title: string };
export type ConsoleResults = { workspaces: ConsoleWorkspaceResult[]; requests: ConsoleRequestResult[] };

export const NO_RESULTS: ConsoleResults = { workspaces: [], requests: [] };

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
