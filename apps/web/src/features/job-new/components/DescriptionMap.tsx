// "Your description" on the Review step (AIV-P1-697, artboard 3.2c RoleNew3.dc.html): the description the draft was read
// from, each line that became a competency highlighted with its number (a link to that competency), each line left out
// struck through, and why. Deviations from the artboard, each kept for a reason:
// - It sits in the left column under the job card, not as its own sticky column: the job card is the left column here
//   (job fields, Save draft), and the 3.2c grid has no place for it. The job card's "Edit job details" is the artboard's
//   "Edit" on this card.
// - No legend: the hint line says what a highlight and its number mean; "skill taken out" and "named, not taken out" are
//   not drawn (next point), and a struck line is named in "Left out, and why" below.
// - The bold skill words and dotted "named, not taken out" words, and the warn-coloured number of a competency missing
//   skills, are not drawn: each competency carries its own group of skills and suggestions (AIV-P1-696), and one with none
//   says "No skills yet" in its row.
// - No selected state (the brand ring on an open competency's mark): the competency list is the existing table, not the
//   artboard's accordion of one open row; a number moves focus to its row instead. Porting the accordion list is AIV-P1-698.
// - The number link is 20 px, as drawn: an inline target in a sentence (WCAG 2.5.8 inline exception), below the house 44 px.
// - The summary strip, weight bar, "Missing skills" tab and folded suggestions are not ported: the step's existing weights
//   total, suggestions and industry-kit sections stay as they are (AIV-P1-698).
// - A left-out line the guard words differently from the description is listed with its reason but not struck through.
import { useTranslations } from '@credalent/i18n/react';
import { EvidenceHighlight, Skeleton } from '@credalent/ui';
import type { DraftResult } from '../domain/draft.ts';

type Drafted = Extract<DraftResult, { status: 'drafted' }>;

type Props = {
  /** Drafting: the description is being read; nothing is shown from an earlier draft. */
  loading: boolean;
  text: string;
  citations: { start: number; end: number; sourceId: string }[];
  /** Each numbered competency's number and name, by row id. */
  numbers: Record<string, number>;
  names: Record<string, string>;
  leftOut: Pick<Drafted, 'leftOutNonSkill' | 'leftOutLine' | 'guardNotes'> | null;
};

export function DescriptionMap({ loading, text, citations, numbers, names, leftOut }: Props) {
  const t = useTranslations('jobDraft');
  if (loading)
    return (
      <section aria-labelledby="description-map" aria-busy="true" className="flex flex-col gap-3">
        <h3 id="description-map" className="text-body font-bold text-text">
          {t('map.heading')}
        </h3>
        <output className="sr-only">{t('map.loading')}</output>
        {['w-full', 'w-11/12', 'w-4/5', 'w-2/3'].map((width) => (
          <Skeleton key={width} className={width} />
        ))}
      </section>
    );
  if (!leftOut) return null;
  const lines = leftOut.guardNotes.flatMap((note) => (note.kind === 'left_out' ? [note] : []));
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
  // Each numbered line's link to its competency, drawn before its highlight.
  const leads = Object.fromEntries(
    Object.entries(numbers).map(([rowId, number]) => [
      rowId,
      <a
        key={rowId}
        href={`#competency-${rowId}`}
        aria-label={t('map.goTo', { number, name: names[rowId] || t('newCompetency') })}
        className="me-1 inline-grid size-5 place-items-center rounded-full bg-action text-meta font-bold text-on-action no-underline"
      >
        {number}
      </a>,
    ]),
  );
  if (!text && !refused && lines.length === 0) return null;
  return (
    <section aria-labelledby="description-map" className="flex flex-col gap-3">
      <h3 id="description-map" className="text-body font-bold text-text">
        {t('map.heading')}
      </h3>
      {text && (
        <>
          <p className="text-meta text-text-2">{t('map.hint')}</p>
          <p className="text-body whitespace-pre-line text-text">
            <EvidenceHighlight
              text={text}
              citations={citations}
              markLabel={t('markLabel')}
              source={t('descriptionSource')}
              leads={leads}
              struck={struck}
            />
          </p>
        </>
      )}
      {(refused || lines.length > 0) && (
        <>
          <h4 className="text-meta font-bold tracking-wide text-text-2 uppercase">{t('map.leftOut')}</h4>
          <ul className="flex flex-col gap-2">
            {refused && <li className="rounded-control bg-surface-subtle p-3 text-body text-text">{refused}</li>}
            {lines.map((note) => (
              <li key={note.line} className="rounded-control bg-surface-subtle p-3 text-body text-text">
                {t('leftOutGuard', { line: note.line, reason: t(`leftOutReason.${note.reason}`) })}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
