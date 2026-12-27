import { dir, type getTranslations, type Locale } from '@credalent/i18n';

// The one plain letter the worker's own emails are (AIV-P2-183, AIV-P2-231): plain HTML, not JSX, because the worker
// renders from its sweeps and runs no JSX. It follows ELayout: Credalent's card, one button, the reason and privacy link.

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function plainLetter(
  t: Awaited<ReturnType<typeof getTranslations>>,
  {
    locale,
    origin,
    synthetic,
    subject,
    said,
    items,
    button,
    link,
    reason,
  }: {
    locale: Locale;
    origin: string;
    synthetic: boolean;
    subject: string;
    said: string[];
    items: string[];
    button: string;
    link: string;
    reason: string;
  },
) {
  const band = synthetic ? [t('emails.layout.devBand')] : [];
  const privacy = { label: t('emails.layout.privacy'), href: `${origin}/privacy` };
  const p = (text: string, style = '') => `<p style="margin:0 0 16px;${style}">${escape(text)}</p>`;
  // The Credalent Blue light values of --bg, --card, --text, --text-muted and --action (packages/tokens).
  const html = `<!doctype html>
<html lang="${locale}" dir="${dir(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:24px;background:#F4F7FC;color:#142343;font-family:Inter,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;font-size:15px;line-height:1.5">
<div style="max-width:560px;margin:0 auto;padding:32px;background:#FFFFFF;border:1px solid #E1E7F1;border-radius:16px">
${band.map((text) => p(text, 'font-size:13px;color:#485875')).join('')}
<img src="${escape(origin)}/brand/credalent-mark.png" alt="${escape(t('emails.layout.logoAlt'))}" width="32" height="32">
<h1 style="margin:16px 0;font-size:22px">${escape(subject)}</h1>${said.map((text) => p(text)).join('')}
${items.length ? `<ul style="margin:0 0 16px;padding-inline-start:20px">${items.map((item) => `<li>${escape(item)}</li>`).join('')}</ul>` : ''}
<p style="margin:0 0 24px"><a href="${escape(link)}" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#315AEB;color:#FFFFFF;font-weight:700;text-decoration:none">${escape(button)}</a></p>
${p(reason, 'font-size:13px;color:#485875')}
<p style="margin:0;font-size:13px"><a href="${escape(privacy.href)}" style="color:#485875">${escape(privacy.label)}</a></p>
</div></body></html>`;
  const text = [
    ...band.flatMap((line) => [line, '']),
    subject,
    '',
    ...said.flatMap((line) => [line, '']),
    ...(items.length ? [...items.map((item) => `- ${item}`), ''] : []),
    `${button}:`,
    link,
    '',
    '--',
    reason,
    `${privacy.label}: ${privacy.href}`,
  ].join('\n');
  return { subject, html, text };
}
