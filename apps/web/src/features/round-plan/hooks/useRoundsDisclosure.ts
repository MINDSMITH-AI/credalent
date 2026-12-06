import { useEffect, useRef, useState } from 'react';

/**
 * The job's round plan on its Interviews tab, folded to a one-line summary (AIV-P1-292): "Edit rounds" opens the editor
 * in place and moves the focus to its heading, so a screen reader says where it went. It starts open only when the job
 * has no rounds.
 */
export function useRoundsDisclosure(roundCount: number) {
  const [expanded, setExpanded] = useState(roundCount === 0);
  // Only a person's "Edit rounds" moves the focus, never the page opening with the editor shown.
  const asked = useRef(false);
  const regionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (expanded && asked.current) regionRef.current?.querySelector<HTMLElement>('h2[tabindex="-1"]')?.focus();
  }, [expanded]);
  return {
    expanded,
    regionRef,
    onToggle() {
      asked.current = true;
      setExpanded(!expanded);
    },
  };
}
