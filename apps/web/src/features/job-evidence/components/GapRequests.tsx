'use client';
// AIV-P2-119: "Draft requests for the gaps that matter most" and its preview, the shared preview-confirm card. The
// ticket's "Nothing changes until you confirm." is not drawn: AGENTS.md 4 says the card does not say so.

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Button, Checkbox, PreviewConfirmCard, StatusBadge } from '@credalent/ui';
import { useId } from 'react';
import { pickKey, toDraft, type AskedLine, type GapPerson, type GapRequestsView } from '../domain/gaps.ts';

/** `reach`: whether there is anyone to ask; if not, why is said under the button. */
export function GapRequests({ view, reach }: { view: GapRequestsView; reach: 'ask' | 'met' | 'unassessed' }) {
  const t = useTranslations('jobEvidence.gaps');
  const why = useId();
  const disabled = reach !== 'ask';
  const people = view.preview?.status === 'ready' ? view.preview.people : [];
  return (
    <div className="flex flex-col items-end gap-1">
      <Button onClick={view.onOpen} disabled={disabled} aria-describedby={disabled ? why : undefined}>
        {t('open')}
      </Button>
      {reach !== 'ask' && (
        <p id={why} className="text-meta text-text-2">
          {t(reach === 'met' ? 'allMet' : 'unassessed')}
        </p>
      )}
      <output className="block text-meta text-text-2 empty:hidden">
        {view.skipped.map((s, i) => (
          // Two unnamed people may share a reason; the list is replaced whole, never reordered.
          <span key={`${i} ${s.reason}`} className="block">
            {t(`skipped.${s.reason}`, { name: s.name ?? t('unnamed') })}
          </span>
        ))}
      </output>
      <PreviewConfirmCard
        open={view.open}
        onOpenChange={(next) => !next && view.onCancel()}
        onCancel={view.onCancel}
        onConfirm={view.onConfirm}
        title={t('title', { count: view.count })}
        confirmLabel={t('confirm', { count: view.count })}
        confirmDisabled={view.count === 0}
        pendingLabel={t('pending')}
        cancelLabel={t('cancel')}
        closeLabel={t('close')}
        errorMessage={t('failed')}
        consequence={t('consequence')}
      >
        <div className="flex flex-col gap-4">
          <p>
            <StatusBadge status="informational" label={t('notSent')} />
          </p>
          {view.preview === null && <output>{t('loading')}</output>}
          {view.preview?.status === 'failed' && <p role="alert">{t('loadFailed')}</p>}
          {view.preview?.status === 'ready' && !people.some(toDraft) && <p>{t('nobody')}</p>}
          <ul className="flex flex-col gap-4">
            {people.map((person) => (
              <Person key={person.candidateId} person={person} view={view} />
            ))}
          </ul>
        </div>
      </PreviewConfirmCard>
    </div>
  );
}

function Person({ person, view }: { person: GapPerson; view: GapRequestsView }) {
  const t = useTranslations('jobEvidence.gaps');
  const format = useFormatter();
  const name = person.name ?? t('unnamed');
  const missing = [...person.competencies, ...person.skills].map((a) => a.name);
  const ticks = [
    ...person.competencies.map((a) => ({ key: pickKey(person.candidateId, 'competency', a.id), label: a.name })),
    ...person.skills.map((a) => ({
      key: pickKey(person.candidateId, 'skill', a.id),
      label: t('skill', { name: a.name }),
    })),
  ];
  return (
    <li className="flex flex-col gap-1 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <p className="font-bold text-text">{name}</p>
      {view.later.has(person.candidateId) && <p className="text-meta text-text-2">{t('later')}</p>}
      {person.open ? (
        <p>{t('openRequest', { name })}</p>
      ) : (
        missing.length > 0 && <p>{t('missing', { names: format.list(missing, { type: 'unit' }) })}</p>
      )}
      {ticks.map((tick) => (
        <Checkbox
          key={tick.key}
          checked={!view.unticked.has(tick.key)}
          onChange={() => view.onToggle(tick.key)}
          label={
            <>
              {tick.label}
              <span className="sr-only">{t('for', { name })}</span>
            </>
          }
        />
      ))}
      {person.asked.map((line) => (
        <AskedText key={line.name} line={line} />
      ))}
    </li>
  );
}

function AskedText({ line }: { line: AskedLine }) {
  const t = useTranslations('jobEvidence.gaps');
  const format = useFormatter();
  const at = new Date(line.at);
  return (
    <p className="text-meta text-text-2">
      {t('asked', {
        skill: line.name,
        state: line.state,
        day: format.dateTime(at, 'weekdayLong'),
        date: format.dateTime(at, 'dayMonth'),
      })}
    </p>
  );
}
