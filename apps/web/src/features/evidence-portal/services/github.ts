'use server';
import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getMyRequest } from '@/server/candidateApplications';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { githubSettings, authorizeGitHub } from '@/server/githubProof';
import { getPortal } from '@/server/portal';
import { publicEntry } from '@/server/publicEntry';
import { portalToken } from '../domain/portal.ts';
import { portalAllowed } from './limit.ts';

export const startGitHubProof = publicEntry(
  'only a current portal link or the signed-in candidate’s own request can start GitHub proof',
  async (input: unknown) => {
    if (!(await portalAllowed())) return 'limited' as const;
    const id = z.union([portalToken, z.uuid()]).safeParse(input);
    if (!id.success) return 'gone' as const;
    const settings = githubSettings();
    if (!settings) return 'unavailable' as const;
    const user = portalToken.safeParse(id.data).success ? null : await getCandidateSessionUserId();
    const key = user ? await getMyRequest(user, id.data) : portalToken.safeParse(id.data).data;
    const state = key && (await getPortal().startGitHubProof(key));
    if (!state) return 'gone' as const;
    redirect((await authorizeGitHub(settings, state, id.data)) as Route);
  },
);
