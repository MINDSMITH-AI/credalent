import { useState } from 'react';
import type { PickedTime } from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';

/**
 * A time picked on the calendar before anyone is chosen (AIV-P1-717): the people who could take it, the job among
 * them, and the time, until the recruiter chooses a person.
 */
export function useSlotPicker() {
  const [people, setPeople] = useState<InterviewRow[] | null>(null);
  const [jobId, setJobId] = useState('');
  const [picked, setPicked] = useState<PickedTime>();
  return {
    people,
    jobId,
    picked,
    onJobChange: setJobId,
    clear: () => setPeople(null),
    pick(choices: InterviewRow[], at?: PickedTime) {
      setPeople(choices);
      // One job among them is the job: preselected, nothing to choose; several, the recruiter chooses first.
      setJobId(new Set(choices.map((choice) => choice.jobId)).size === 1 ? (choices[0]?.jobId ?? '') : '');
      setPicked(at);
    },
  };
}
