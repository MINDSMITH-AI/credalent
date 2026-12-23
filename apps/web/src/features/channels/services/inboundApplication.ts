import 'server-only';
import { IntakeError } from '@credalent/intake';
import { apiAnswer, type ApiCaller } from '@/server/apiKeyEndpoint';
import { getFiles } from '@/server/files';
import { getIntake } from '@/server/intake';
import {
  fileNameSchema,
  inboundRequestSchema,
  MAX_BODY_BYTES,
  REFUSAL_STATUS,
  RETRY_AFTER,
} from '../domain/inboundApi.ts';

const refuse = (code: string) => {
  const answer = apiAnswer(REFUSAL_STATUS[code] ?? 500, { error: code });
  const wait = RETRY_AFTER[code];
  if (wait) answer.headers.set('Retry-After', String(wait));
  return answer;
};

/** The body, or null once it passes `max`: the declared length is not trusted. */
async function readBody(request: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get('content-length')) > max) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop cancels the stream.
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > max) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** The one file of the multipart field `file`, or null for anything else. */
async function fileOf(request: Request, body: Uint8Array<ArrayBuffer>): Promise<File | null> {
  try {
    const headers = { 'content-type': request.headers.get('content-type') ?? '' };
    const files = (await new Response(body, { headers }).formData()).getAll('file');
    return files.length === 1 && files[0] instanceof File ? files[0] : null;
  } catch {
    // Not multipart.
    return null;
  }
}

/**
 * A file is stored inside the job's locked transaction, which holds a pooled connection, so only this many at a time:
 * fewer than the web pool's connections, so a system sending many at once never starves the app. One more is told to retry.
 */
// shortcut: per replica, and the upload stays inside the lock; store the blob outside the transaction when customers
// need more than two sends at a time.
export const MAX_IN_FLIGHT = 2;
let inFlight = 0;

/**
 * Files one CV through the job's API channel (`receiveChannelArrival`), which checks the job is this workspace's, the
 * channel on, the job open, the file and the daily cap. Answers 202 with the arrival's opaque id and nothing else.
 */
export async function inboundApplication(request: Request, jobId: string, caller: ApiCaller): Promise<Response> {
  const parsed = inboundRequestSchema.safeParse({
    jobId,
    idempotencyKey: request.headers.get('idempotency-key') ?? '',
  });
  if (!parsed.success)
    return refuse(parsed.error.issues.some((i) => i.path[0] === 'jobId') ? 'job_not_found' : 'invalid_request');
  const body = await readBody(request, MAX_BODY_BYTES);
  if (!body) return refuse('file_too_large');
  const file = await fileOf(request, body);
  if (!file || !fileNameSchema.safeParse(file.name).success) return refuse('invalid_request');
  if (!getFiles()) return apiAnswer(503, { error: 'unavailable' });
  const data = new Uint8Array(await file.arrayBuffer());
  // SAFETY: mutation check: dropped this refusal -> route.test.ts "at once" failed
  if (inFlight >= MAX_IN_FLIGHT) return refuse('busy');
  inFlight++;
  try {
    const { arrivalId } = await caller.run((ctx) =>
      getIntake().receiveChannelArrival(ctx, {
        jobId: parsed.data.jobId,
        channel: 'api',
        // Per key, so one system's "a1" is never another's.
        externalId: `${caller.keyId}:${parsed.data.jobId}:${parsed.data.idempotencyKey}`,
        fileName: file.name,
        data,
      }),
    );
    return apiAnswer(202, { id: arrivalId });
  } catch (error) {
    if (error instanceof IntakeError && REFUSAL_STATUS[error.code]) return refuse(error.code);
    throw error;
  } finally {
    inFlight--;
  }
}
