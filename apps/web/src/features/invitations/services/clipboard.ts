/** The invitation's link and message are copied, and never written to browser storage (AGENTS.md 1.2). */
export const copyText = (text: string) => navigator.clipboard.writeText(text);
