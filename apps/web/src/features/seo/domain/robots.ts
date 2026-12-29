// What crawlers may not fetch (AIV-P5-005): the recruiter app, the portal, the client view, My applications (which
// holds the portfolio editor), the apply form, the operator console and the API. Those pages also send "noindex" from
// their own layouts; robots.txt alone does not keep a linked page out of a search index.
const disallowed = [
  '/app',
  '/i/',
  '/invited/',
  '/l/',
  '/pick/',
  '/r/',
  '/share/',
  '/candidates/data-request/',
  '/candidates/me',
  '/jobs/*/apply',
  '/ops',
  '/api/',
] as const;

export const robotsFor = (origin: string) => ({
  rules: { userAgent: '*', allow: '/', disallow: [...disallowed] },
  sitemap: `${origin}/sitemap.xml`,
});
