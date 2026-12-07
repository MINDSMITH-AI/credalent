// Lets a declined transcript colour a hiring decision: reported.
import { getConsent } from './x.ts';
export const hold = (id: string) => getConsent(id) === null;
