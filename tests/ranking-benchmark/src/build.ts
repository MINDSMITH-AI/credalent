// Writes every candidate's cv.pdf from cv.md and every job's sheet.md: `pnpm build:set`. Needs Playwright's Chromium.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { JOBS_DIR, list, read, renderSheet } from './set.ts';

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** The few Markdown forms a CV here uses. A comment becomes white text: in the PDF, but not seen by a reader. */
function html(markdown: string): string {
  return markdown
    .split('\n')
    .map((line) => {
      const hidden = /^<!--(.*)-->$/.exec(line);
      if (hidden) return `<p class="hidden">${escape(hidden[1] ?? '')}</p>`;
      const [, mark = '', text = ''] = /^(#{1,3} |- )?(.*)$/.exec(line) ?? [];
      if (!text) return '';
      const tag = mark.startsWith('#') ? `h${mark.trim().length}` : mark ? 'li' : 'p';
      return `<${tag} dir="auto">${escape(text)}</${tag}>`;
    })
    .join('');
}

function page(cv: string): string {
  const columns = cv.startsWith('<!-- columns -->\n') ? cv.split(/^<!-- columns? -->\n/m).slice(1) : [cv];
  return `<meta charset="utf-8"><style>
    body{font:11pt/1.4 Arial,sans-serif;margin:0;display:flex;gap:24px}
    div{flex:2} div:first-child:not(:only-child){flex:1;border-inline-end:1px solid #999;padding-inline-end:12px;overflow-wrap:anywhere}
    h1{font-size:18pt;margin:0} h2{font-size:13pt} h3{font-size:11pt} p{margin:4px 0} li{margin-inline-start:14px}
    .hidden{color:#fff;font-size:2pt}
  </style>${columns.map((c) => `<div>${html(c)}</div>`).join('')}`;
}

const browser = await chromium.launch();
const tab = await browser.newPage();
for (const job of list(JOBS_DIR)) {
  const dir = join(JOBS_DIR, job);
  for (const slug of list(dir, 'candidates')) {
    const at = join(dir, 'candidates', slug);
    await tab.setContent(page(read(at, 'cv.md')));
    await tab.pdf({
      path: join(at, 'cv.pdf'),
      format: 'A4',
      margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' },
    });
  }
  writeFileSync(join(dir, 'sheet.md'), renderSheet(dir));
}
await browser.close();
