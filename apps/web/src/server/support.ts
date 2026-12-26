import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { SupportContract } from '@credalent/support';
import { createSupport } from '@credalent/support/composition';
import { clock } from './clock';
import { getDb } from './db';
import { getWorkspaces } from './workspace';

// A member's side of support requests (AIV-P2-185). The operator team's side is the console's, not built here.
let support: SupportContract | undefined;
export const getSupport = (): SupportContract =>
  (support ??= createSupport(getWorkspaces(), createAudit(getDb()), clock));
