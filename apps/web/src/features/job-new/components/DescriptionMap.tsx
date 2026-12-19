// "Your description" on the Review step (AIV-P1-697, artboard 3.2c RoleNew3.dc.html): the description the draft was read
// from, each line that became a competency highlighted with its number (a link to that competency), and the lines left out
// with why. Deviations from the artboard:
// - Left-out lines are listed with their reasons under the text, not also struck through inline: the fairness guard gives
//   each line as it read it, which need not match the description's own spacing.
// - The artboard's bold skill words and dotted "named, not taken out" words are not drawn: each competency now carries its
//   own group of skills and suggestions (AIV-P1-696), and one with none says so in its row.
// - The summary strip, weight bar, "Missing skills" tab and the folded suggestions list are not ported: the Review step's
//   existing weights total, suggestions and industry kit sections stay as they are.
import { useTranslations } from '@credalent/i18n/react';
import { EvidenceHighlight } from '@credalent/ui';
import type { DraftResult } from '../domain/draft.ts';

type Drafted = Extract<DraftResult, { status: 'drafted' }>;

type Props = {
  text: string;
  citations: { start: number; end: number; sourceId: string }[];
  /** Each numbered competency's number and name, by row id. */
  numbers: Record<string, number>;
  names: Record<string, string>;
  leftOut: Pick<Drafted, 'leftOutNonSkill' | 'leftOutLine' | 'guardNotes'>;
};

export function DescriptionMap({ text, citations, numbers, names, leftOut }: Props) {
  const t = useTranslations('jobDraft');
  const lines = leftOut.guardNotes.flatMap((note) => (note.kind === 'left_out' ? [note] : []));
  // The model's own refusal line, or its generic note when neither it nor the guard named a line (AIV-P1-289, AIV-P1-484).
  const refused =
    leftOut.leftOutNonSkill && (leftOut.leftOutLine || lines.length === 0)
      ? leftOut.leftOutLine
        ? t('leftOutLine', { line: leftOut.leftOutLine })
        : t('leftOut')
      : null;
  if (!text) return null;
  // Each numbered line's link to its competency, drawn before its highlight.
  const leads = Object.fromEntries(
    Object.entries(numbers).map(([rowId, number]) => [
      rowId,
      <a
        key={rowId}
        href={`#competency-${rowId}`}
        aria-label={t('map.goTo', { number, name: names[rowId] ?? '' })}
        className="me-1 inline-grid size-5 place-items-center rounded-full bg-action text-meta font-bold text-on-action no-underline"
      >
        {number}
      </a>,
    ]),
  );
  return (
    <section aria-labelledby="description-map" className="flex flex-col gap-3">
      <h3 id="description-map" className="text-body font-bold text-text">
        {t('map.heading')}
      </h3>
      <p className="text-meta text-text-2">{t('map.hint')}</p>
      <p className="text-body whitespace-pre-line text-text">
        <EvidenceHighlight
          text={text}
          citations={citations}
          markLabel={t('markLabel')}
          source={t('descriptionSource')}
          leads={leads}
        />
      </p>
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
