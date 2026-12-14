import { useState } from 'react';
import type { CopyLink, CopyState } from '../domain/copyLink.ts';

/** Copies one link and reports the result, for an announced message. Never written to browser storage (AGENTS.md 1.2). */
export function useCopyLink(): CopyLink {
  const [state, setState] = useState<CopyState>(null);
  async function copy(which: 'direct' | 'linkedin', url: string) {
    const ok = await navigator.clipboard.writeText(url).then(
      () => true,
      () => false,
    );
    setState({ which, ok });
  }
  return { state, copy };
}
