import { runTask } from '@credalent/ai';

export const x = async (i: any, ctx: unknown) => runTask(await i.getPracticalFacts(ctx, 'a'));
