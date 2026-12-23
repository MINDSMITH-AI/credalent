// Reads a key by hand and declares nothing.
export async function POST(request: Request) {
  return new Response(request.headers.get('authorization'));
}
