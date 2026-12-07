// Reads the candidate's consent to order candidates: reported.
import { getConsent } from './x.ts';
export const rank = (id: string) => (getConsent(id) ? 1 : 0);
