import { useEffect, useState } from 'react';
import type { MessageView } from '../domain/message.ts';
import type * as actions from '../services/message.ts';

type Preview = MessageView['preview'];

/**
 * "Preview as" one person (AIV-P2-073): the real template from the server, a moment after typing stops. `ask` is the
 * request as JSON, or null with nothing to preview; only the answer to the newest ask is shown.
 */
export function useMessagePreview(ask: string | null, services: Pick<typeof actions, 'previewMessage'>): Preview {
  /** The newest preview answer, for the request it answered. */
  const [answer, setAnswer] = useState<{ key: string; preview: Preview } | null>(null);
  useEffect(() => {
    if (!ask) return;
    const timer = setTimeout(() => {
      services.previewMessage(JSON.parse(ask)).then(
        (r) => setAnswer({ key: ask, preview: r.status === 'ready' ? r : { status: 'failed' } }),
        () => setAnswer({ key: ask, preview: { status: 'failed' } }),
      );
    }, 400);
    return () => clearTimeout(timer);
  }, [ask, services]);
  return !ask ? { status: 'empty' } : answer?.key === ask ? answer.preview : { status: 'loading' };
}
