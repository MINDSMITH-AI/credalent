// "Your description" on the Review step (AIV-P1-697, artboard 3.2c RoleNew3.dc.html): the description the draft was read
// from, each line that became a competency highlighted with its number (a link to that competency), each line left out
// struck through, and why. AIV-P1-698 added the card, its legend, the sticky column (NewJobForm) and the open competency's
// brand ring. Deviations from the artboard, each kept for a reason:
// - No "Edit" button on this card: "Edit job details" on the job card above is that control, and the job card (job fields,
//   which the artboard does not draw) sits above the two columns.
// - The legend's "Became a competency" is underlined, with no highlight swatch (the highlighter marks cited evidence only).
//   It names only what is drawn: the bold skill words ("Skill taken out") and dotted "Named, not taken out" words are
//   not drawn, because the draft does not say which skill words it left in the description.
// - The number link is 20 px, as drawn: an inline target in a sentence (WCAG 2.5.8 inline exception), below the house 44 px.
// - A left-out line the guard words differently from the description is listed with its reason but not struck through.
// - Lines no competency cites and nothing left out are listed as not used (AIV-P1-781), folded past ten: every line is
//   accounted for. A list, not the house table: each row is a sentence already shown in full above it.
// - A line that asks for a gender, an age, a marital status, a nationality or a photo (AIV-P1-773) is listed as left out
//   of scoring, then one note saying candidates read the description as written: the artboard draws no such warning.
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Card, EvidenceHighlight, Note, Skeleton } from '@credalent/ui';
import { unusedLines, type DraftResult } from '../domain/draft.ts';

type Drafted = Extract<DraftResult, { status: 'drafted' }>;

type Props = {
  /** Drafting: the description is being read; nothing is shown from an earlier draft. */
  loading: boolean;
  text: string;
  citations: { start: number; end: number; sourceId: string }[];
  /** Each numbered competency's number, and every kept competency's name, by row id. */
  numbers: Record<string, number>;
  names: Record<string, string>;
  leftOut: Pick<Drafted, 'leftOutNonSkill' | 'leftOutLine' | 'guardNotes'> | null;
  /** The open competency's row id: its mark carries the brand ring (AIV-P1-698). */
  selected?: string | null;
  /** Row ids of competencies with no skill yet: their number is drawn in the warning colour, and said. */
  gaps?: readonly string[];
  /** A number was chosen: opens that competency and moves to it. Without it the number is a plain anchor. */
  onSelect?: (rowId: string) => void;
};

export function DescriptionMap(props: Props) {
  const { loading, text, numbers, names, leftOut, selected, gaps = [], onSelect } = props;
  const t = useTranslations('jobDraft');
  const tf = useTranslations('fairWording');
  const format = useFormatter();
  const heading = (
    <h2 id="description-map" className="font-display text-section text-text">
      {t('map.heading')}
    </h2>
  );
  if (loading)
    return (
      <Card as="section" aria-labelledby="description-map" aria-busy="true" contentClassName="flex flex-col gap-3">
        {heading}
        {['w-full', 'w-11/12', 'w-4/5', 'w-2/3'].map((width) => (
          <Skeleton key={width} className={width} />
        ))}
      </Card>
    );
  if (!leftOut) return null;
  const lines = leftOut.guardNotes.flatMap((note) => (note.kind === 'renamed' ? [] : [note]));
  // The model's own refusal line, or its generic note when neither it nor the guard named a line (AIV-P1-289, AIV-P1-484).
  const refused =
    leftOut.leftOutNonSkill && (leftOut.leftOutLine || lines.length === 0)
      ? leftOut.leftOutLine
        ? t('leftOutLine', { line: leftOut.leftOutLine })
        : t('leftOut')
      : null;
  // Each left-out line where the description holds it as written: drawn struck through (the reasons say what it means).
  const struck = [...lines.map((note) => note.line), leftOut.leftOutLine ?? ''].flatMap((line) => {
    const start = line ? text.indexOf(line) : -1;
    return start < 0 ? [] : [{ start, end: start + line.length }];
  });
  // A line said to be left out is never a competency's highlight too (AIV-P1-800).
  const citations = props.citations.filter((c) => !struck.some((s) => s.start < c.end && c.start < s.end));
  // Each numbered line's link to its competency, drawn before its highlight.
  const leads = Object.fromEntries(
    Object.entries(numbers).map(([rowId, number]) => [
      rowId,
      <a
        key={rowId}
        href={`#competency-${rowId}`}
        aria-label={t(gaps.includes(rowId) ? 'map.goToGap' : 'map.goTo', {
          number,
          name: names[rowId] || t('newCompetency'),
        })}
        aria-current={rowId === selected || undefined}
        onClick={(e) => {
          if (!onSelect) return;
          e.preventDefault();
          onSelect(rowId);
        }}
        className={`me-1 inline-grid size-5 place-items-center rounded-full text-meta font-bold no-underline ${
          gaps.includes(rowId)
            ? 'bg-warn-bg text-warn-text inset-ring-2 inset-ring-warn-border'
            : 'bg-action text-on-action'
        }`}
      >
        {number}
      </a>,
    ]),
  );
  if (!text && !refused && lines.length === 0) return null;
  const unused = unusedLines(text, [...citations, ...struck], Object.values(names));
  const asked = lines.filter((note) => note.kind === 'protected').length;
  return (
    <Card as="section" aria-labelledby="description-map" contentClassName="flex flex-col gap-3">
      {heading}
      {text && (
        <>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 rounded-control bg-surface-subtle px-3 py-2 text-meta text-text-2">
            <li className="underline decoration-2 underline-offset-2">{t('map.legendCompetency')}</li>
            <li className="line-through">{t('map.legendLeftOut')}</li>
          </ul>
          <p className="text-meta text-text-2">{t('map.hint')}</p>
          <p className="text-body whitespace-pre-line text-text">
            <EvidenceHighlight
              text={text}
              citations={citations}
              markLabel={t('markLabel')}
              source={t('descriptionSource')}
              leads={leads}
              struck={struck}
              selected={selected ?? null}
            />
          </p>
        </>
      )}
      {(refused || lines.length > 0) && (
        <>
          <h3 className="text-meta font-bold tracking-wide text-text-2 uppercase">{t('map.leftOut')}</h3>
          <ul className="flex flex-col gap-2">
            {refused && <li className="rounded-control bg-surface-subtle p-3 text-body text-text">{refused}</li>}
            {lines.map((note) => (
              <li key={note.kind + note.line} className="rounded-control bg-surface-subtle p-3 text-body text-text">
                {note.kind === 'protected'
                  ? [
                      t('leftOutProtected', {
                        line: note.line,
                        asks: format.list(note.asks.map((trait) => tf(`traits.${trait}`))),
                      }),
                      note.dropped.length > 0 && t('leftOutWith', { names: format.list(note.dropped) }),
                    ]
                      .filter(Boolean)
                      .join(' ')
                  : t('leftOutGuard', { line: note.line, reason: t(`leftOutReason.${note.reason}`) })}
              </li>
            ))}
          </ul>
          {asked > 0 && (
            <Note tone="warn" lead={tf('listedDescription', { count: asked })}>
              {tf('consider', { count: asked })}
            </Note>
          )}
        </>
      )}
      {unused.length > 0 && (
        <details open={unused.length <= 10}>
          <summary className="min-h-11 cursor-pointer py-2 text-body font-bold">
            {t('map.unused', { count: unused.length })}
          </summary>
          <p className="text-meta text-text-2">{t('map.unusedNote')}</p>
          <ul className="mt-2 flex list-disc flex-col gap-1 ps-5 text-meta text-text">
            {unused.map(({ line, start }) => (
              <li key={start}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
