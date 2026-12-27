import { z } from 'zod';
import { EMPTY_LIST } from '@/features/members/domain/teamList.ts';
import { csvDownload } from '@/server/csvDownload';
import { workspaceAction } from '@/server/workspace';

const emptyList = workspaceAction('member.invite', async () => EMPTY_LIST, { input: z.undefined() });

// "Get the empty list" (AIV-P2-210): the four columns and nothing else, for whoever may bring a list.
export const GET = async (): Promise<Response> => csvDownload(await emptyList(undefined), 'team-list.csv');
