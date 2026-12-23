import { inboundApplication } from '@/features/channels/services/inboundApplication';
import { apiKeyEndpoint } from '@/server/apiKeyEndpoint';

// AIV-P2-172: a company's own system sends one CV for a job with a workspace key. POST only, so anything else is 405 and
// nothing is ever read back; the proxy leaves /api/v1 alone, so the body limit is the handler's own.
export const POST = apiKeyEndpoint(
  async (request, { params }: RouteContext<'/api/v1/jobs/[jobId]/applications'>, caller) =>
    inboundApplication(request, (await params).jobId, caller),
);
