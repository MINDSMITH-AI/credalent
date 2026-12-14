import * as z from 'zod/mini';

// What the host may say to a widget over postMessage, parsed at the trust boundary (AGENTS.md 3.7): anything that does not
// fit is dropped, never patched up. zod/mini, as the rest of the frame (a classic build would add 450 KB).

export type Theme = 'light' | 'dark';
/** What a widget shows: nothing yet, a result, or that the result was an error or did not parse. */
export type HostStatus = 'loading' | 'ready' | 'error';
/** A CallToolResult as the host relays it; its structured content is parsed by the widget's domain, never trusted. */
export type ToolResult = { structuredContent?: unknown; content?: unknown; isError?: boolean | undefined };

const envelope = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.optional(z.number()),
  method: z.optional(z.string()),
  params: z.optional(z.record(z.string(), z.unknown())),
  result: z.optional(z.unknown()),
  error: z.optional(z.unknown()),
});
export type HostMessage = z.infer<typeof envelope>;

const theme = z.object({ theme: z.optional(z.enum(['light', 'dark'])) });
const toolResult = z.object({
  structuredContent: z.optional(z.unknown()),
  content: z.optional(z.unknown()),
  isError: z.optional(z.boolean()),
});
const initialized = z.object({ hostContext: z.optional(theme) });

/** The message when it is JSON-RPC 2.0 shaped, else null. */
export const parseHostMessage = (data: unknown): HostMessage | null => {
  const parsed = envelope.safeParse(data);
  return parsed.success ? parsed.data : null;
};

/** The theme a `host-context-changed` carries, if it names one the widget knows. */
export const themeOf = (params: unknown): Theme | null => {
  const parsed = theme.safeParse(params);
  return (parsed.success && parsed.data.theme) || null;
};

/** The theme in `ui/initialize`'s answer. */
export const initialThemeOf = (result: unknown): Theme | null => {
  const parsed = initialized.safeParse(result);
  return (parsed.success && parsed.data.hostContext?.theme) || null;
};

/** A tool result that does not fit is an error result, so the widget shows its error state and never guesses. */
export const toolResultOf = (params: unknown): ToolResult => {
  const parsed = toolResult.safeParse(params);
  return parsed.success ? parsed.data : { isError: true };
};

/**
 * Whether a message from `origin` is the host's: once the host has answered `ui/initialize` from an origin, only that
 * origin is. An opaque origin ("null") cannot be named as a target, so it stays unpinned.
 */
export const pinnedOrigin = (origin: string): string | null => (origin === 'null' || origin === '' ? null : origin);
export const fromHost = (pinned: string | null, origin: string): boolean => pinned === null || origin === pinned;
