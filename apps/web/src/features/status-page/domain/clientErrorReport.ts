import { z } from 'zod';
import { DIGEST, ERROR_SURFACES } from './errorSurface.ts';
import { ROUTE_SEGMENTS } from './routeTemplate.ts';

// Apart from errorSurface.ts, which browser code imports: zod there was shipped to and run on every public page (AIV-P5-006).

// A route template: lowercase literal segments, or [id] where a segment was a value (an id, token or slug with digits).
const ROUTE = /^\/(?:(?:[a-z][a-z-]*|\[id\])(?:\/(?:[a-z][a-z-]*|\[id\]))*)?$/;

const knownRoute = (route: string) => route.split('/').every((s) => !s || s === '[id]' || ROUTE_SEGMENTS.has(s));

/**
 * What the browser tells the server about a crash (AGENTS 1.2): an opaque digest, the surface and the route template, nothing else. Strict,
 * so a field added by mistake is refused, never logged. The route is a template (routeTemplate); no URL, query or message.
 */
export const clientErrorReport = z.strictObject({
  digest: z.string().regex(DIGEST).optional(),
  surface: z.enum(ERROR_SURFACES),
  route: z.string().max(200).regex(ROUTE).refine(knownRoute),
});
export type ClientErrorReport = z.infer<typeof clientErrorReport>;
