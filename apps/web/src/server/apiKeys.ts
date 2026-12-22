import 'server-only';
import type { ApiKeyContract } from '@credalent/identity';
import { createApiKeys } from '@credalent/identity/composition';
import { getDb } from './db';

let apiKeys: ApiKeyContract | undefined;
export const getApiKeys = (): ApiKeyContract => (apiKeys ??= createApiKeys(getDb()));
