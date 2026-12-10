import 'server-only';
import { env } from './env';

/** The site's public origin for canonical links and the sitemap: AUTH_URL, which every deployed environment sets (env.ts). */
// shortcut: the local default is Next's own dev port; no deployed environment reaches it.
export const siteOrigin = (): string => new URL(env().AUTH_URL ?? 'http://localhost:3000').origin;
