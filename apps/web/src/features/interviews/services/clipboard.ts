// AIV-P1-307: the link and the invitation text are copied with the Clipboard API and never written to browser storage
// (AGENTS.md 1.2).
export const copyText = (text: string) => navigator.clipboard.writeText(text);
