import { PROFICIENCY_LEVELS, type CompetencyGuide, type Competency } from '@credalent/jobs';
import { useTranslations } from '@credalent/i18n/react';
import { Accordion, Button, Card, Chip, Empty, LevelMeter, Note, Rank, Skeleton, Tile } from '@credalent/ui';
import { History, ListChecks, UserRound } from 'lucide-react';
import { anchorLine, weightsTotal, type SkillsView } from '../domain/rubric.ts';
import { CompetencySkills } from './RubricSkills.tsx';

const ANCHOR_LEVELS = [1, 3, 5] as const;
const LEVELS = [1, 2, 3, 4, 5] as const;
const isLevel = (level: number): level is (typeof LEVELS)[number] => LEVELS.some((l) => l === level);

type SummaryProps = {
  competencies: readonly Competency[];
  version: number;
  /** The version an edit goes into: the open one, or the next number when none is open. */
  editsVersion: { version: number; open: boolean };
  hiringOwner: string | null;
  /** A hiring owner invited to the job who has not accepted yet (AIV-P1-280); read when there is no hiring owner. */
  invitedOwner: string | null;
  /** The version line and "Optional review before you approve" are said to the recruiter, who edits and approves. */
  forRecruiter: boolean;
};

/** The R-Rubric artboard's three summary cards: competencies, version, hiring owner (AIV-P1-508). */
export function RubricSummary({
  competencies,
  version,
  editsVersion,
  hiringOwner,
  invitedOwner,
  forRecruiter,
}: SummaryProps) {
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
      meta: forRecruiter
        ? t(editsVersion.open ? 'openVersion' : 'nextVersion', { version: editsVersion.version })
        : null,
    },
    {
      icon: <UserRound className="size-4.5" />,
      title: hiringOwner
        ? tj('hiringOwner', { name: hiringOwner })
        : invitedOwner
          ? tj('invitedOwner', { name: invitedOwner })
          : tj('noHiringOwner'),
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

type ListState = { status: 'loading' } | { status: 'error'; onRetry: () => void } | { status: 'ready' };

/** "What the job needs" read: loading, error (no half-drawn weights), empty, or one row per competency. */
export function NeedsList({
  state,
  competencies,
  guides,
  skills = [],
}: {
  state: ListState;
  competencies: readonly Competency[];
  guides: Record<string, CompetencyGuide>;
  /** What the shown version requires (AIV-P1-560), listed under the competency each sits under. */
  skills?: SkillsView['rows'];
}) {
  const t = useTranslations('rubric');
  if (state.status === 'loading')
    return (
      <div className="px-6 pb-6">
        <output className="sr-only">{t('loading')}</output>
        <div aria-busy="true">
          <Skeleton className="h-48" />
        </div>
      </div>
    );
  if (state.status === 'error')
    return (
      <div className="flex flex-col items-start gap-3 px-6 pb-6">
        <div role="alert">
          <Note tone="err" lead={t('errorLead')}>
            {t('error')}
          </Note>
        </div>
        <Button onClick={state.onRetry}>{t('retry')}</Button>
      </div>
    );
  if (competencies.length === 0) return <Empty title={t('noRubric')}>{t('noRubricBody')}</Empty>;
  return (
    <ul aria-label={t('needs')}>
      {competencies.map((c, i) => (
        <li key={c.name}>
          <CompetencyNeed rank={i + 1} competency={c} guide={guides[c.name] ?? null} skills={skills} />
        </li>
      ))}
    </ul>
  );
}

/**
 * One competency of "What the job needs" as the artboard's `.cr-x` row: name, Mandatory, weight; its details open to
 * the target level, what counts as evidence and what does not, and its code anchors (AIV-P1-190) when it has them.
 */
function CompetencyNeed({
  rank,
  competency: c,
  guide,
  skills,
}: {
  rank: number;
  competency: Competency;
  guide: CompetencyGuide | null;
  skills: SkillsView['rows'];
}) {
  const t = useTranslations('rubric');
  const tp = useTranslations('proficiency');
  return (
    <Accordion
      leading={<Rank n={rank} />}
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
          <h3 className="text-eyebrow text-text-3 uppercase">{t('target')}</h3>
          <LevelMeter level={c.levelNeeded} label={tp('level', { level: c.levelNeeded })} />
          {isLevel(c.levelNeeded) && (
            <span className="text-meta text-text-2">{t(`levelMeaning.${c.levelNeeded}`)}</span>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <h3 className="text-eyebrow text-text-3 uppercase">{t('counts')}</h3>
          <span className="text-meta text-text-2">{c.evidenceExpected}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <h3 className="text-eyebrow text-text-3 uppercase">{t('notCounted')}</h3>
          <span className="text-meta text-text-2">{t('notCountedList')}</span>
        </div>
      </div>
      <CompetencySkills skills={skills} competency={c} />
      {guide && <GuideDisclosure guide={guide} />}
    </Accordion>
  );
}

function GuideDisclosure({ guide }: { guide: CompetencyGuide }) {
  const t = useTranslations('rubric');
  const tp = useTranslations('proficiency');
  const { levels, anchors } = guide;
  // A native disclosure: the summary takes focus and opens with Enter or Space, like "Show scoring definitions".
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-2 text-meta font-bold pointer-coarse:min-h-11">
        {t('levelGuide')}
      </summary>
      <dl className="flex flex-col gap-2">
        {/* A version published before the five levels has no description for 2 and 4: those rows are left out. */}
        {PROFICIENCY_LEVELS.map(
          (level) =>
            levels?.[level] && (
              <div key={level} className="flex flex-col gap-0.5">
                <dt className="text-meta font-bold">{tp('level', { level })}</dt>
                <dd className="text-meta text-text-2">{levels[level]}</dd>
              </div>
            ),
        )}
        {(['indicators', 'negativeIndicators'] as const).map(
          (field) =>
            guide[field].length > 0 && (
              <div key={field} className="flex flex-col gap-0.5">
                <dt className="text-meta font-bold">{t(field)}</dt>
                <dd className="text-meta text-text-2">
                  <ul className="list-disc ps-5">
                    {guide[field].map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </dd>
              </div>
            ),
        )}
        <div className="flex flex-col gap-0.5">
          <dt className="text-meta font-bold">{t('codeAnchors')}</dt>
          {anchors ? (
            ANCHOR_LEVELS.map((level) => (
              <dd key={level} className="text-meta text-text-2">
                <span className="font-bold">{tp('level', { level })}</span> {anchorLine(anchors[level])}
              </dd>
            ))
          ) : (
            <dd className="text-meta text-text-2">{t('noCodeAnchors')}</dd>
          )}
        </div>
      </dl>
      <p className="mt-1 text-meta text-text-3">{t('guideNote')}</p>
    </details>
  );
}
