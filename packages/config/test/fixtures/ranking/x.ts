import type { Entitlements } from '@credalent/billing';
import { createBilling } from '@credalent/billing/composition';
import type { Portfolio } from '@credalent/portfolio';
import type { Job } from '@credalent/jobs';
import type { Item } from '@credalent/evidence/src/domain/item';

export type Used = [Entitlements, typeof createBilling, Portfolio, Job, Item];
