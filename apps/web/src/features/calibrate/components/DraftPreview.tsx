import { useTranslations } from '@credalent/i18n/react';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CloseIcon,
  EvidenceHighlight,
  IconButton,
  IconRadioGroup,
  Input,
  Label,
  PencilIcon,
  PreviewBanner,
} from '@credalent/ui';
import { useId, type ReactNode } from 'react';
import { needsReason, REASON_MAX, VIEWS, type CalibrateCard, type View } from '../domain/calibrate.ts';
import { edited, type DraftCard as Card } from '../domain/draft.ts';

// The "Calibrate with AI" button that opened it is gone: focus moves into the drafts (WCAG 2.4.3).
const focusOnOpen = (element: HTMLElement | null) => element?.focus();

const ICONS: Record<View, ReactNode> = {
  agree: <CheckIcon />,
  higher: <ArrowUpIcon />,
  lower: <ArrowDownIcon />,
};

type Handlers = {
  onEdit: (candidateId: string) => void;
  onLeaveOut: (candidateId: string) => void;
  onChoose: (candidateId: string, view: View) => void;
  onReason: (candidateId: string, text: string) => void;
};

/**
 * "Calibrate with AI" (AIV-P2-142): the six drafted views in the shared preview-confirm card, "Nothing changes until
 * you confirm." Deviation from Calibrate.dc.html, on the owner's word of 10 Dec 2026: the artboard draws no AI draft;
 * each card is labelled "Drafted by AI" with its view in words, lists its cited sources, and its edit, leave-out and
 * view controls are icon-only with a tooltip. "Confirm all" keeps its words: a person confirms every view (AGENTS.md 1.5).
 */
export function DraftPreview({
  six,
  cards,
  confirmable,
  onConfirm,
  onDiscard,
  ...handlers
}: Handlers & {
  six: readonly CalibrateCard[];
  cards: readonly Card[];
  confirmable: boolean;
  onConfirm: () => Promise<void>;
  onDiscard: () => void;
}) {
  const t = useTranslations('calibrate.draft');
  return (
    <div className="px-5 pb-5">
      <PreviewBanner
        title={t('title')}
        confirmLabel={t('confirm')}
        pendingLabel={t('pending')}
        cancelLabel={t('discard')}
        footer={t('footer')}
        errorMessage={t('error')}
        confirmDisabled={!confirmable}
        onConfirm={onConfirm}
        onCancel={onDiscard}
      >
        <ol ref={focusOnOpen} tabIndex={-1} className="m-0 list-none p-0 outline-none">
          {six.map((row) => {
            const card = cards.find((c) => c.candidateId === row.candidateId);
            return card && <DraftCard key={row.candidateId} row={row} card={card} {...handlers} />;
          })}
        </ol>
      </PreviewBanner>
    </div>
  );
}

function DraftCard({
  row,
  card,
  onEdit,
  onLeaveOut,
  onChoose,
  onReason,
}: Handlers & { row: CalibrateCard; card: Card }) {
  const t = useTranslations('calibrate');
  const reasonId = useId();
  const name = row.name ?? t('unnamed');
  const id = row.candidateId;
  const { view } = card;
  const word = view && t(`views.${view}`);
  return (
    <li className="flex flex-col gap-2 border-t border-border py-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <span className="w-7 font-semibold text-text-2 tabular-nums">{t('rank', { rank: row.rank })}</span>
        <div className="min-w-0 flex-[1_1_14rem]">
          <p className="font-semibold text-text">
            {name}{' '}
            <span className="font-normal text-text-2 tabular-nums">{t('score', { score: row.backedScore })}</span>
          </p>
          <p className="mt-1 inline-flex items-center gap-1.5 text-meta font-semibold text-text">
            {view && <span aria-hidden="true">{ICONS[view]}</span>}
            {!word
              ? t('draft.none')
              : edited(card) || !card.draft
                ? t('yourView', { view: word })
                : t('draft.drafted', { view: word })}
          </p>
          {needsReason(view) && !card.editing && <p className="text-body text-text">{card.text}</p>}
        </div>
        <div className="flex gap-2">
          <IconButton
            label={t('draft.edit', { name })}
            icon={<PencilIcon />}
            aria-pressed={card.editing}
            onClick={() => onEdit(id)}
          />
          {card.draft && (
            <IconButton label={t('draft.leaveOut', { name })} icon={<CloseIcon />} onClick={() => onLeaveOut(id)} />
          )}
        </div>
      </div>
      {card.editing && (
        <div className="flex flex-col gap-2 ps-12">
          <IconRadioGroup
            legend={t('group', { name })}
            value={view ?? ''}
            options={VIEWS.map((v) => ({ value: v, label: ICONS[v], word: t(`views.${v}`) }))}
            onValueChange={(chosen) => onChoose(id, chosen as View)}
          />
          {needsReason(view) && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={reasonId}>
                {t('reasonLabel', { name, direction: view === 'higher' ? 'higher' : 'lower' })}
              </Label>
              <Input
                id={reasonId}
                value={card.text}
                maxLength={REASON_MAX}
                required
                aria-invalid={!card.text.trim() || undefined}
                onChange={(event) => onReason(id, event.target.value)}
              />
            </div>
          )}
        </div>
      )}
      {card.draft && card.draft.citations.length > 0 && (
        <div className="ps-12">
          <p className="text-meta text-text-2">{t('draft.sources')}</p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-meta text-text">
            {card.draft.citations.map((c) => (
              <li key={`${c.itemId}:${c.quote}`}>
                <span className="font-semibold">{c.label || t('draft.unlabelled')}</span>{' '}
                <EvidenceHighlight
                  text={c.quote}
                  citations={[{ start: 0, end: c.quote.length, sourceId: c.itemId }]}
                  markLabel={t('draft.mark')}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}
