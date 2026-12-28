import 'server-only';
import { isReachable } from '@credalent/db/client';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import tokens from '@credalent/tokens/tokens.json' with { type: 'json' };
import { getProbeDb } from './db';
import { env } from './env';

// AIV-P1-347: when the site is down on purpose (MAINTENANCE=on) or the database does not answer, every page is the
// branded 503 with Retry-After, and nothing else leaks. One cheap probe per replica every few seconds, shared by all
// requests in that window, so a healthy database costs one `select 1` per window and a dead one holds no request long.
// shortcut: the check is per replica and cached for 5 s, so a recovered database shows pages again within that window;
// move the readiness split and a static fallback origin to the edge tickets (AIV-P5-E03, #34).
const WINDOW_MS = 5_000;
let probe: { at: number; down: Promise<boolean> } | undefined;

export async function siteUnavailable(now = Date.now()): Promise<boolean> {
  return env().MAINTENANCE === 'on' || databaseDown(now);
}

/** The cached probe alone, which /api/ready answers with: a flood of calls costs one query per window (AIV-P1-402). */
export async function databaseDown(now = Date.now()): Promise<boolean> {
  if (!probe || now - probe.at >= WINDOW_MS)
    probe = { at: now, down: isReachable(getProbeDb(), 2000).then((ok) => !ok) };
  return probe.down;
}

const HEADERS = { 'Retry-After': '30', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' };
// The shared Logo's mark (packages/ui Logo.tsx) inline: this page loads no stylesheet, so the cobalt tile, white C and
// mint tick take their values from the tokens package.
const { brand, 'on-brand': onBrand, 'brand-mint': mint } = tokens.color.light;
const MARK = `<svg aria-hidden="true" viewBox="0 0 40 40" width="32" height="32" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><rect width="40" height="40" rx="12" fill="${brand}"/><path d="M25 10a11.3 11.3 0 1 0 3.4 17.8" stroke="${onBrand}"/><path d="m16 19 4.6 4.6L32 12" stroke="${mint}"/></svg>`;
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The 503 for a path: JSON for the API, a self-contained branded page for everything else (no stylesheet to fail). */
export async function unavailableResponse(pathname: string): Promise<Response> {
  if (pathname.startsWith('/api/') || pathname.startsWith('/.well-known/'))
    return Response.json({ status: 'unavailable' }, { status: 503, headers: HEADERS });
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const status = env().STATUS_URL;
  const html = `<!doctype html><html lang="${defaultLocale}"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(t('errors.maintenanceTitle'))}</title><style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:flex;flex-direction:column;justify-content:center;font:16px/1.5 system-ui,sans-serif;background:Canvas;color:CanvasText}main{max-width:28rem;margin:0 auto;padding:1.5rem}h1{font-size:1.75rem;margin:.5rem 0}a{color:inherit}.logo{display:flex;align-items:center;gap:.6rem}</style></head><body><main id="content"><p class="logo">${MARK}<strong>${escape(t('shell.wordmark'))}</strong></p><p>503</p><h1>${escape(t('errors.maintenanceTitle'))}</h1><p>${escape(t('errors.maintenanceBody'))}</p><p><a href="">${escape(t('errors.retry'))}</a>${status ? ` · <a href="${escape(status)}">${escape(t('errors.maintenanceStatus'))}</a>` : ''}</p></main></body></html>`;
  return new Response(html, { status: 503, headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' } });
}
