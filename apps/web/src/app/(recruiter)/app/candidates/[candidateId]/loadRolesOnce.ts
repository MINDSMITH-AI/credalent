import { cache } from 'react';
import { loadRoles } from '@/features/evidence-profile/services/loadHistory.ts';

/** One read of a person's jobs per request, shared by the layout (which decides the 404 before the page streams) and the page. */
export const loadRolesOnce = cache(loadRoles);
