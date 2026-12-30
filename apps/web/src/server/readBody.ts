import 'server-only';

/** The body, or null once it passes `max`: the declared length is not trusted. */
// shortcut: leaving the loop cancels the stream, so a client still sending an over-limit chunked body may see the
// connection close before it reads the 413 (nothing is stored; untested behind the Azure ingress). Drain a bounded
// amount first if a customer's system reports it.
export async function readBody(request: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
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
