// What the copy buttons report (AIV-P3-018). Pure types: the hook owns the state (ADR-003).
export type CopyState = { which: 'direct' | 'linkedin'; ok: boolean } | null;
export type CopyLink = { state: CopyState; copy: (which: 'direct' | 'linkedin', url: string) => Promise<void> };
