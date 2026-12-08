import { useSelectedLayoutSegment } from 'next/navigation';
import { parseJobPage } from '../domain/jobHeader.ts';

/** The job page open under the job layout, for the stage tabs' aria-current. */
export const useCurrentJobPage = () => parseJobPage(useSelectedLayoutSegment());

/** The job description page: it has a heading of its own and is no step (AIV-P1-337). */
export const useOnDescriptionPage = () => useSelectedLayoutSegment() === 'description';
