import type { RoleRequestStatus } from '@credalent/ops';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { roleRequestsHref } from '../domain/roleRequests.ts';

/** The role requests list (AIV-P5-016): which row is open, the filter and the last change's confirmation. */
export function useRoleRequestsController() {
  const router = useRouter();
  const [openId, onOpen] = useState<string | null>(null);
  const [done, onDone] = useState<'handled' | 'declined' | null>(null);
  return {
    openId,
    onOpen,
    done,
    onDone,
    onFilterChange: (filter: RoleRequestStatus) => {
      onDone(null);
      router.push(roleRequestsHref(filter) as Route);
    },
  };
}
