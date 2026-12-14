import { useState } from 'react';
import { setAgentHidden } from '../services/agentBanner.ts';

/** Whether the person has hidden the assistant strip, on every page. */
export function useAgentBanner(initial: boolean) {
  const [hidden, setHidden] = useState(initial);
  return {
    hidden,
    onChange: (next: boolean) => {
      setHidden(next);
      // Not saved means the next load shows the strip again, which loses nothing: leave the page as it is.
      setAgentHidden(next).catch(() => {});
    },
  };
}
