import type { CodeAnchors, Competency } from '@credalent/jobs';
import { useTranslations } from '@credalent/i18n/react';
import { Accordion, Card, Chip, LevelMeter, Tile } from '@credalent/ui';
import { History, ListChecks, UserRound } from 'lucide-react';
import { anchorLine, weightsTotal } from '../domain/rubric.ts';

const ANCHOR_LEVELS = [1, 3, 5] as const;
const LEVELS = [1, 2, 3, 4, 5] as const;
const isLevel = (level: number): level is (typeof LEVELS)[number] => LEVELS.some((l) => l === level);

type SummaryProps = {
  competencies: readonly Competency[];
  version: number;
  /** The version an edit goes into: the open one, or the next number when none is open. */
  editsVersion: { version: number; open: boolean };
  hiringOwner: string | null;
  /** "Optional review before you approve": said to the recruiter, who approves; not to the hiring owner. */
  forRecruiter: boolean;
};

/** The R-Rubric artboard's three summary cards: competencies, version, hiring owner (AIV-P1-508). */
export function RubricSummary({ competencies, version, editsVersion, hiringOwner, forRecruiter }: SummaryProps) {
  const t = useTranslations('rubric.summary');
  const tj = useTranslations('jobHeader');
  const cards = [
    {
      icon: <ListChecks className="size-4.5" />,
      title: t('competencies', { count: competencies.length }),
      meta: t('mandatory', {
        count: competencies.filter((c) => c.type === 'mandatory').length,
        total: weightsTotal(competencies),
      }),
    },
    {
      icon: <History className="size-4.5" />,
      title: t('version', { version }),
      meta: t(editsVersion.open ? 'openVersion' : 'nextVersion', { version: editsVersion.version }),
    },
    {
      icon: <UserRound className="size-4.5" />,
      title: hiringOwner ? tj('hiringOwner', { name: hiringOwner }) : tj('noHiringOwner'),
      meta: forRecruiter ? t('ownerReview') : null,
    },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {cards.map((card) => (
        <Card key={card.title} contentClassName="flex items-center gap-4">
          <Tile>{card.icon}</Tile>
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="text-card text-text">{card.title}</h3>
            {card.meta && <span className="text-meta text-text-2">{card.meta}</span>}
          </div>
        </Card>
      ))}
    </div>
  );
}

/**
 * One competency of "What the job needs" as the artboard's `.cr-x` row: name, Mandatory, weight; its details open to
 * the target level, what counts as evidence and what does not, and its code anchors (AIV-P1-190) when it has them.
 */
export function CompetencyNeed({ competency: c, anchors }: { competency: Competency; anchors: CodeAnchors | null }) {
  const t = useTranslations('rubric');
  return (
    <Accordion
      title={c.name}
      toggleLabel={t('details', { name: c.name })}
      meta={c.origin === 'suggested_by_aivera' && <Chip className="mt-1">{t('suggestedAccepted')}</Chip>}
      action={
        <>
          {c.type === 'mandatory' && <Chip tone="info">{t('type.mandatory')}</Chip>}
          <b className="w-11 text-end text-label tabular-nums">{t('weight', { weight: c.weightPercent })}</b>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <h4 className="text-eyebrow text-text-3 uppercase">{t('target')}</h4>
          <LevelMeter level={c.levelNeeded} label={t('levelOf', { level: c.levelNeeded })} />
          {isLevel(c.levelNeeded) && (
            <span className="text-meta text-text-2">{t(`levelMeaning.${c.levelNeeded}`)}</span>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <h4 className="text-eyebrow text-text-3 uppercase">{t('counts')}</h4>
          <span className="text-meta text-text-2">{c.evidenceExpected}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <h4 className="text-eyebrow text-text-3 uppercase">{t('notCounted')}</h4>
          <span className="text-meta text-text-2">{t('notCountedList')}</span>
        </div>
      </div>
      {anchors && <CodeAnchorsDisclosure anchors={anchors} />}
    </Accordion>
  );
}

function CodeAnchorsDisclosure({ anchors }: { anchors: CodeAnchors }) {
  const t = useTranslations('rubric');
  // A native disclosure: the summary takes focus and opens with Enter or Space, like "Show scoring definitions".
  return (
    <details>
      <summary className="min-h-10 cursor-pointer py-2 text-meta font-semibold pointer-coarse:min-h-11">
        {t('codeAnchors')}
      </summary>
      <dl className="flex flex-col gap-2">
        {ANCHOR_LEVELS.map((level) => (
          <div key={level} className="flex flex-col gap-0.5">
            <dt className="text-meta font-semibold">{t('codeAnchorLevel', { level })}</dt>
            <dd className="text-meta text-text-2">{anchorLine(anchors[level])}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
