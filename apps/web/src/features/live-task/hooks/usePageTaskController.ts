import { useEffect, useRef, useState } from 'react';
import { POLL_MS, type TaskPage } from '../domain/liveTask.ts';
import { pollPageTask } from '../services/taskLink.ts';

/**
 * The candidate's interview page asking for its task (AIV-P2-102): once at once and then every 5 seconds, which also
 * tells the interviewer the page is open. The task it gets is shown until it ends (`onEnded`); the next one gets a new
 * `key`, so its page starts afresh. It sends the link's token only: no focus, tab, paste or keystroke.
 */
// shortcut: polling, not a push: one small server action every 5 s while the page is open; move to a stream if the pilot
// shows many open pages.
export function usePageTaskController(token: string) {
  const [shown, setShown] = useState<{ page: TaskPage; key: number } | null>(null);
  // A ref: the timer reads whether a task is being shown without restarting.
  const idle = useRef(true);
  useEffect(() => {
    let stopped = false;
    const ask = async () => {
      // A failed poll is tried again on the next tick.
      const outcome = await pollPageTask({ token }).catch(() => null);
      // A link that is not open stays closed: no more asks.
      if (outcome?.status === 'gone') stopped = true;
      if (stopped || outcome?.status !== 'open' || !idle.current) return;
      idle.current = false;
      setShown((current) => ({ page: outcome.page, key: (current?.key ?? 0) + 1 }));
    };
    void ask();
    const timer = setInterval(() => !stopped && void ask(), POLL_MS);
    // A page in a background tab has its timers slowed: ask again the moment it is back, so the page counts as open.
    const back = () => !document.hidden && !stopped && void ask();
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      stopped = true;
      clearInterval(timer);
    };
  }, [token]);
  return {
    shown,
    onEnded: () => {
      idle.current = true;
    },
  };
}
