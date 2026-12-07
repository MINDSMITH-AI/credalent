// Submitting a scorecard reads the consent answers: reported, as the interviews module's reader list is by file.
import { listConsents } from './x.ts';
export const submit = (ids: string[]) => listConsents(ids);
