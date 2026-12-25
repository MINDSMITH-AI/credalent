import { useRef, useState } from 'react';
import { shareText, type RequestPreviewView } from '../domain/request.ts';
import type * as clipboard from '../services/clipboard.ts';
import type * as actions from '../services/evidenceRequest.ts';

/**
 * One person's link to copy or share (AIV-P2-163, AIV-P1-204), with the generic text to send it with.
 * SAFETY: the text is the generic line and the link alone, never the person's name, address or message (AGENTS.md 1.2).
 */
export function useRequestLink(
  services: typeof clipboard & Pick<typeof actions, 'reissueEvidenceRequestLink' | 'prepareEvidenceRequestLink'>,
  share: Parameters<typeof shareText>[0],
) {
  const [link, setLink] = useState<RequestPreviewView['link']>(null);
  const [copied, setCopied] = useState<RequestPreviewView['copied']>(null);
  const [shareError, setShareError] = useState<RequestPreviewView['shareError']>(null);
  // The shown link's token, which "I sent it" sends back: in memory only, never browser storage (AGENTS.md 1.2).
  const token = useRef<string | null>(null);
  const copy = async (value: string) =>
    setCopied(
      await services.copyText(value).then(
        () => 'link' as const,
        () => 'failed' as const,
      ),
    );
  const show = (path: string, how: 'copy' | 'whatsapp') => {
    const url = services.absoluteUrl(path);
    const shown = { url, text: shareText(share, url), how };
    setCopied(null);
    setLink(shown);
    return shown;
  };
  return {
    link,
    copied,
    shareError,
    clearShareError: () => setShareError(null),
    /** "Make a new link" for a waiting request: rejects with the refusal, which its card shows. */
    async reissue(requestId: string) {
      const outcome = await services
        .reissueEvidenceRequestLink({ requestId })
        .catch(() => ({ status: 'failed' as const }));
      if (outcome.status !== 'linked') throw new Error(outcome.status);
      show(outcome.path, 'copy');
    },
    /** "Copy link" or "Share on WhatsApp" for a draft: the link is shown, and copied where asked. */
    async prepare(requestId: string, how: 'copy' | 'whatsapp', onShown: () => void) {
      setShareError(null);
      const outcome = await services
        .prepareEvidenceRequestLink({ requestId })
        .catch(() => ({ status: 'failed' as const }));
      if (outcome.status !== 'prepared') {
        setShareError(outcome.status);
        throw new Error(outcome.status);
      }
      token.current = outcome.token;
      const shown = show(outcome.path, how);
      onShown();
      if (how === 'copy') await copy(shown.text);
    },
    token: () => token.current,
    copy,
    /** The link opens nothing once it is cleared here: a new "Copy link" replaces it. */
    clear() {
      token.current = null;
      setLink(null);
    },
  };
}
