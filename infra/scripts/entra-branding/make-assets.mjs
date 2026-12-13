// Renders the Company branding images from the brand mark and the R-SignIn artboard (Credalent Blue). Run once after a brand change,
// commit the PNGs: `node infra/scripts/entra-branding/make-assets.mjs` (needs the repo's Playwright Chromium
// and network for Google Fonts). Sizes are Entra's limits; apply.sh checks the byte limits.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
// Playwright is a dependency of tests/e2e, not of the repo root.
const { chromium } = createRequire(join(here, '../../../tests/e2e/package.json'))('@playwright/test');
const out = join(here, 'assets');
const mark = `data:image/png;base64,${readFileSync(join(here, '../../../apps/web/public/brand/credalent-mark.png')).toString('base64')}`;
const fonts =
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=block">';
const tile = (px) => `<img src="${mark}" width="${px}" height="${px}" style="display:block">`;
const tick =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8EF1DF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

const assets = [
  {
    file: 'banner-logo.png',
    w: 245,
    h: 36,
    html: `<div style="display:flex;align-items:center;gap:10px;height:36px">${tile(36)}<span style="font:700 26px/1 Inter;letter-spacing:-0.05em;color:#142343">Credalent</span></div>`,
  },
  { file: 'square-logo.png', w: 180, h: 180, html: tile(180) }, // 180, not Entra's 240 maximum: from 200 px the PNG is over its 10 KB cap
  { file: 'favicon.png', w: 32, h: 32, html: tile(32) },
  {
    // The R-SignIn artboard's navy panel, centred: Entra crops the image equally from both sides (seen 29 Nov 2026).
    // No wordmark: the banner logo already heads the sign-in box.
    file: 'background.png',
    w: 1920,
    h: 1080,
    opaque: true,
    html: `<div style="width:1920px;height:1080px;background:#142343;color:#FFFFFF;display:flex;align-items:center;justify-content:center;font-family:Inter">
      <div style="width:640px;display:flex;flex-direction:column;gap:36px">
        <p style="margin:0;font:700 72px/1.1 Inter;letter-spacing:-0.05em">A clearer view of <span style="color:#8EF1DF">every hire.</span></p>
        <div style="width:460px;display:flex;flex-direction:column;gap:18px;border-radius:20px;padding:28px;background:#FFFFFF;color:#142343;box-shadow:0 24px 60px rgba(0,0,0,0.35)">
          <div style="display:flex;gap:14px;align-items:center">
            <span style="width:52px;height:52px;border-radius:50%;background:#EAF0FF;color:#244DD6;display:flex;align-items:center;justify-content:center;font:600 18px Inter">HA</span>
            <span style="font:700 19px/26px Inter">Hessa Al Mazrouei<br><span style="font:400 16px Inter;color:#5D6C86">QA Automation Engineer</span></span>
          </div>
          <div style="display:flex;gap:18px;align-items:center">
            <div style="width:110px;height:110px;border-radius:50%;background:conic-gradient(#315AEB 0 72%,#5877DD 72% 85%,#EAF0F7 85%);display:flex;align-items:center;justify-content:center">
              <div style="width:88px;height:88px;border-radius:50%;background:#FFFFFF;display:flex;flex-direction:column;align-items:center;justify-content:center;font:400 14px Inter;color:#5D6C86"><b style="font:700 30px Inter;color:#142343">72</b>backed</div>
            </div>
            <span style="font:400 16px Inter;color:#5D6C86">Up to 85 if the claim holds</span>
          </div>
          <p style="margin:0;font:400 19px/30px Inter">Hessa wrote <span style="background:#D5F6EB;color:#075F53;padding:1px 4px;border-radius:4px;border-bottom:2px solid #142343">148 of 171 test cases</span> in the checkout suite.</p>
          <span style="font:400 14px 'JetBrains Mono',monospace;color:#5D6C86">checkout-suite · CI logs</span>
        </div>
        <ul style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:14px;font:400 22px/32px Inter;color:#AEB9C7">
          ${[
            'Every score cites the work it rests on.',
            'Claims are labelled as claims.',
            'Nobody is rejected automatically.',
          ]
            .map(
              (t) =>
                `<li style="display:flex;gap:14px;align-items:flex-start"><span style="margin-top:5px;display:flex">${tick}</span>${t}</li>`,
            )
            .join('')}
        </ul>
      </div>
    </div>`,
  },
];

const browser = await chromium.launch();
try {
  for (const a of assets) {
    const page = await browser.newPage({ viewport: { width: a.w, height: a.h } });
    await page.setContent(`<!doctype html>${fonts}<body style="margin:0;background:transparent">${a.html}</body>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(out, a.file), omitBackground: !a.opaque, type: 'png' });
    await page.close();
  }
} finally {
  await browser.close();
}
