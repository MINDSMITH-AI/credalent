'use server';
// A server action cannot be declared by an API key.
export const keyed = apiKeyEndpoint(async () => new Response());
