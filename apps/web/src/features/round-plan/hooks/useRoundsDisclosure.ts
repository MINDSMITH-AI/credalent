import { useEffect, useRef, useState } from 'react';

/**
 * The job's round plan on its Interviews tab, folded to a one-line summary (AIV-P1-292): "Edit rounds" opens the editor
 * in place and moves the focus into it. It starts open only when the job has no rounds.
 */
export function useRoundsDisclosure(roundCount: number) {
  const [expanded, setExpanded] = useState(roundCount === 0);
  const [opened, setOpened] = useState(false);
  const regionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (opened) regionRef.current?.focus();
  }, [opened]);
  return {
    expanded,
    regionRef,
    onToggle() {
      setExpanded(!expanded);
      // Only a person's "Edit rounds" moves the focus, never the page opening with the editor shown.
      setOpened(!expanded);
    },
  };
}
