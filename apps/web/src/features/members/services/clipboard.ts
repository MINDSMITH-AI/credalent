// AIV-P1-205: the invitation link is the app's own origin and `/invite?token=…`; it is copied with the Clipboard API
// and never written to browser storage (AGENTS.md 1.2).
// The interviews feature uses these two through this feature's index.ts (AIV-P1-312).
// shortcut: features/evidence-requests/services/clipboard.ts holds the same two lines; drop it when that file is next
// touched.
export const absoluteUrl = (path: string) => new URL(path, window.location.origin).href;
export const copyText = (text: string) => navigator.clipboard.writeText(text);
