'use client';

import { CorrectionRequest } from '@/features/settings/components/CorrectionRequest.tsx';
import type { CorrectionRow } from '@/features/settings/domain/corrections.ts';
import { useCorrectionController } from '@/features/settings/hooks/useCorrectionController.ts';

export function DataRequestsClient({ requests }: { requests: CorrectionRow[] }) {
  return requests.map((request) => <One key={request.requestId} request={request} />);
}

function One({ request }: { request: CorrectionRow }) {
  return <CorrectionRequest request={request} view={useCorrectionController(request.requestId)} />;
}
