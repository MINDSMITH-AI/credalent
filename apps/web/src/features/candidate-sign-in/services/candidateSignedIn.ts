import 'server-only';
import { getCandidateSessionUserId } from '@/server/candidateAuth';

/**
 * Whether a candidate is signed in, for the recruiter door's notice (AIV-P1-348 D-19). Only yes or no leaves the
 * candidate site: the recruiter pages never read who the candidate is (ADR-009, `recruiter-app-no-candidate-data`).
 */
export const candidateSignedIn = async (): Promise<boolean> => (await getCandidateSessionUserId()) !== null;
