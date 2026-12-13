import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';

// AIV-P1-092. `next dev` serves this project, so HSTS and the production policy are checked by tests/e2e/production.
// The add-job, add-applicants and add-cvs-check specs use the `test` of ./csp.ts, so a violation fails those journeys,
// the browser's CV upload to Azurite included (AIV-P1-214).
for (const [path, header, value] of [
  ['/', 'content-security-policy', "frame-ancestors 'none'"],
  ['/jobs', 'x-frame-options', 'DENY'],
] as const) {
  test(`Scenario: ${path} carries ${header}`, async ({ request }) => {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.headers()[header]).toContain(value);
  });
}

// SAFETY: mutation check: removed X-Frame-Options and frame-ancestors from securityHeaders -> this test failed (run on the production build)
test('Scenario: Framing is refused', async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? '').origin;
  // A real server on another port is another origin: a route-fulfilled or made-up host is refused by the browser's
  // local network checks before the policy is read, which would pass this test without it.
  const framer = createServer((_request, response) =>
    response.setHeader('content-type', 'text/html').end(`<iframe src="${origin}/sign-in"></iframe>`),
  );
  await new Promise<void>((resolve) => framer.listen(0, 'localhost', resolve));
  try {
    await page.goto(`http://localhost:${(framer.address() as AddressInfo).port}/`);
    // The page's load event waits for the iframe, so by now it either rendered the sign-in page or was refused.
    const urls = page.frames().map((f) => f.url());
    expect(urls).toHaveLength(2);
    expect(urls).not.toContainEqual(expect.stringContaining(origin));
  } finally {
    framer.close();
  }
});
