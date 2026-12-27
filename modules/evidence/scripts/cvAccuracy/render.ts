// Draws the synthetic CVs as files, with the browser the end-to-end tests use (AIV-P1-756).
import { docx, paragraph } from '@credalent/documents/fixtures';
import { chromium } from '@playwright/test';
import type { Case } from './cases.ts';

const CSS = `body{font:10.5pt Arial,sans-serif;margin:0;color:#111}h1{font-size:20pt;margin:0}h2{font-size:12pt;margin:14px 0 4px}
p,ul{margin:3px 0}.r{display:flex;justify-content:space-between}.two{display:flex;gap:26px}.two>aside{width:28%}.two>main{width:68%}
.band{background:#16324f;color:#fff;padding:14px}.me{float:right;width:80px;height:80px;background:#8a8f98;border-radius:50%}`;

const words = (c: Case) =>
  c.arabic
    ? { experience: 'الخبرة العملية', skills: 'المهارات', place: 'دبي' }
    : { experience: 'Experience', skills: 'Skills', place: 'Dubai' };

function html(c: Case): string {
  const { experience, skills, place } = words(c);
  const jobs = c.roles
    .map(
      (r) =>
        `<div class=r><b>${r.title}</b><span>${r.dates}</span></div><ul>${r.lines.map((l) => `<li>${l}</li>`).join('')}</ul>`,
    )
    .join('');
  const work = `<h2>${experience}</h2>${jobs}`;
  const list = `<h2>${skills}</h2>`;
  const inline = `${list}<p>${c.skills.join(', ')}</p>`;
  const contact = `<p>${place} | cv@example.com</p>`;
  const title = `<h1>${c.name}</h1>`;
  const linked = '<p><a href="https://portfolio.credalent.example/cv">Portfolio of projects and pages</a></p>';
  const body: Partial<Record<Case['kind'], string>> = {
    linked: `${title}${contact}${linked}${work}${inline}`,
    photo: `<div class=me></div>${title}${contact}${work}${inline}`,
    sidebar: `<div class=two><aside>${list}${c.skills.map((s) => `<p>${s}</p>`).join('')}</aside><main>${title}${contact}${work}</main></div>`,
    band: `<div class=band>${title}${contact}</div>${work}${inline}`,
  };
  return `<html dir=${c.arabic ? 'rtl' : 'ltr'}><style>${CSS}</style>${body[c.kind] ?? `${title}${contact}${work}${inline}`}</html>`;
}

/** The dates a browser writes into a PDF, fixed: the same case is the same bytes. */
const undated = (pdf: Buffer) =>
  Buffer.from(pdf.toString('latin1').replace(/\(D:\d{14}/g, '(D:20260101000000'), 'latin1');

/** Each case's file, in order. */
export async function* render(cases: readonly Case[]): AsyncGenerator<{ case: Case; name: string; data: Buffer }> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 });
    const print = async (content: string, margin: string) => {
      await page.setContent(content);
      return undated(
        await page.pdf({
          format: 'A4',
          printBackground: true,
          margin: { top: margin, bottom: margin, left: margin, right: margin },
        }),
      );
    };
    for (const c of cases) {
      if (c.kind === 'word') {
        const { experience, skills, place } = words(c);
        const lines = [c.name, `${place} | cv@example.com`, experience];
        for (const r of c.roles) lines.push(r.title, r.dates, ...r.lines);
        yield {
          case: c,
          name: `${c.id}.docx`,
          data: Buffer.from(docx([...lines, skills, c.skills.join(', ')].map(paragraph).join(''))),
        };
        continue;
      }
      if (!/scan|phone/.test(c.kind)) {
        yield { case: c, name: `${c.id}.pdf`, data: await print(html(c), '48px') };
        continue;
      }
      // A scan or a phone's photo: the page as a picture, the photo turned a little on a dark table in uneven light.
      const phone = c.kind === 'phone-photo';
      await page.setContent(`<body style="padding:48px">${html(c)}</body>`);
      const picture = (await page.screenshot({ type: 'jpeg', quality: phone ? 55 : 80 })).toString('base64');
      const look = phone
        ? 'transform:rotate(1.6deg) scale(.93);filter:brightness(.86) blur(.3px)'
        : 'filter:grayscale(1)';
      yield {
        case: c,
        name: `${c.id}.pdf`,
        data: await print(
          `<body style="margin:0;height:100vh;overflow:hidden;background:${phone ? '#4b4038' : '#fff'}"><img style="display:block;width:100%;height:100vh;${look}" src="data:image/jpeg;base64,${picture}"></body>`,
          '0px',
        ),
      };
    }
  } finally {
    await browser.close();
  }
}
