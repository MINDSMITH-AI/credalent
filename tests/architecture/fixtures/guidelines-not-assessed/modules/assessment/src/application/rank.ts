// Reads the candidate's guidelines tick to order candidates: reported.
import { guidelinesRead } from './x.ts';
export const rank = (c: { guidelinesRead: Date | null }) => (guidelinesRead(c) ? 1 : 0);
