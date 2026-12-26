'use client';

import { RequestView } from '@/features/support/components/RequestView.tsx';
import type { RequestDetail } from '@/features/support/domain/help.ts';
import { useRequestController } from '@/features/support/hooks/useRequestController.ts';

export function RequestClient({ request }: { request: RequestDetail }) {
  return <RequestView request={request} view={useRequestController(request.id)} />;
}
