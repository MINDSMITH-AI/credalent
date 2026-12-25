// The summary strip of artboard 3.2c (AIV-P1-698): one line of counts and a weight bar, one block per competency. Deviations:
// - A desirable block is outlined and unfilled, not striped: the stripe is the claim hatch, which DESIGN.md keeps for
//   unproven claims. The note under the counts and the block's name say "desirable".
// - "Mandatory" and "desirable" are the app's words for the artboard's "must" and "nice".
// - Blocks are 44 px high (the artboard's 28), and at least 24 px wide, so a 1% block can still be pressed.
import { useTranslations } from '@credalent/i18n/react';
import { Card } from '@credalent/ui';
import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import type { summaryOf } from '../domain/draft.ts';

type Props = {
  summary: ReturnType<typeof summaryOf>;
  openId: string | null;
  /** A block was pressed: opens that competency and moves to it. */
  onSelect: (rowId: string) => void;
};

const b = (chunks: ReactNode) => <b className="me-0.5 text-section font-bold text-text tabular-nums">{chunks}</b>;

const plain = (chunks: ReactNode) => <b>{chunks}</b>;

export function DraftSummary({ summary, openId, onSelect }: Props) {
  const t = useTranslations('jobDraft');
  const { blocks, mandatory, desirable, skills, forReview, missing } = summary;
  return (
    <Card as="section" aria-label={t('summary.label')} contentClassName="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-label text-text-2">
        <span>{t.rich('summary.competencies', { count: blocks.length, b })}</span>
        <span>{t.rich('summary.skills', { count: skills, b })}</span>
        <span>{t.rich('summary.types', { mandatory, desirable, b })}</span>
        {forReview > 0 && <span>{t.rich('summary.forReview', { count: forReview, b })}</span>}
        {missing.length > 0 && (
          <span className="inline-flex items-center gap-1.5 font-bold text-warn-text">
            <TriangleAlert aria-hidden="true" className="size-3.5" />
            <span>{t.rich('summary.missing', { count: missing.length, b: plain })}</span>
          </span>
        )}
        <span className="ms-auto text-meta">{t('summary.barNote')}</span>
      </div>
      <ul aria-label={t('summary.bar')} className="flex gap-0.75 overflow-x-auto p-1">
        {blocks.map((block, i) => {
          const name = t('summary.block', {
            number: i + 1,
            name: block.name || t('newCompetency'),
            weight: block.weight,
            type: t(`types.${block.desirable ? 'desirable' : 'mandatory'}`),
          });
          return (
            <li key={block.id} className="flex min-w-6 basis-0" style={{ flexGrow: block.weight }}>
              <button
                type="button"
                title={name}
                aria-label={name}
                aria-current={block.id === openId || undefined}
                onClick={() => onSelect(block.id)}
                className={`h-11 w-full cursor-pointer rounded-xs text-meta font-bold not-focus-visible:aria-current:outline-3 not-focus-visible:aria-current:-outline-offset-3 not-focus-visible:aria-current:outline-text ${
                  block.desirable ? 'border-2 border-border-strong bg-surface text-text' : 'bg-action text-on-action'
                }`}
              >
                {i + 1}
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
