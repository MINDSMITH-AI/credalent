import { resultsText, type PackResultsData } from '../../domain/email.ts';
import { Callout, color, EmailLayout, Heading, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// AIV-P1-306: a decided pack's results in the email itself, HTML and plain text, to the people the recruiter confirmed.
// No artboard draws the report; it follows EPack and ELayout (docs/01-design/artboards): heading, body, callout, footer.
// Deviations: no status line (the line under the heading says who recorded the decisions and when), no button or link
// (the reader needs none), and no highlighter: in an email it marks what the recipient must do, and this one asks for
// nothing (DESIGN.md). React escapes every string below, so candidate
// and source text can never become markup.

const muted = { color: color.light.textMuted, fontSize: '14px', lineHeight: '20px' };
const h2 = { margin: 0, fontSize: '20px', lineHeight: '26px', fontWeight: 700 };
const h3 = { margin: '0 0 4px', fontSize: '16px', lineHeight: '24px', fontWeight: 700 };

export function packResults(report: PackResultsData, { t, layout }: TemplateContext) {
  const { dir } = layout;
  const copy: LayoutCopy = { ...layout, title: report.title, preheader: t('emails.packResults.preheader') };
  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{report.title}</Heading>
      <Text dir={dir}>{report.recorded}</Text>
      {report.people.flatMap((p, i) => [
        <Text key={i} dir={dir} top={16}>
          <h2 style={h2}>{p.name}</h2>
          <strong>{p.decision}</strong>
          {p.scores.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </Text>,
        ...p.sections.map((s) => (
          <Text key={`${i}:${s.title}`} dir={dir}>
            <h3 style={h3}>{s.title}</h3>
            <ul style={{ margin: 0, paddingInlineStart: '20px' }}>
              {s.items.map((item, n) => (
                // The model may repeat a sentence, and items are never reordered.
                <li key={n}>
                  {item.text}
                  {item.source && (
                    <div className="e-muted" style={muted}>
                      {item.source}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Text>
        )),
      ])}
      <Callout dir={dir}>{report.closing.join(' ')}</Callout>
    </EmailLayout>
  );
  // The whole report, exactly as "Copy report" gives it, after the layout's own lines.
  const text = [...(layout.devBand ? [layout.devBand, ''] : []), layout.sentBy, '', resultsText(report)];
  return { subject: report.title, element, text };
}
