'use server';
import { publicEntry } from '@/server/publicEntry';
import { portalToken } from '../domain/portal.ts';
import { portalAllowed } from './limit.ts';
import { beginGitHubProof } from './steps.ts';

export const startGitHubProof = publicEntry(
  'only a current portal link can start GitHub proof; the signed-in candidate has their own action',
  async (input: unknown) => {
    if (!(await portalAllowed())) return 'limited' as const;
    const token = portalToken.safeParse(input);
    return token.success ? beginGitHubProof(() => token.data, token.data) : ('gone' as const);
  },
);
