import { useState } from 'react';

export function useStepController(initial = 0) {
  const [selected, select] = useState(initial);
  return { selected, select };
}
