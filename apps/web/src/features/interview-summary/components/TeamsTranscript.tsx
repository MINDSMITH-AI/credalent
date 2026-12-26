import { useTranslations } from '@credalent/i18n/react';
import type { TeamsTranscriptView } from '@credalent/interviews';
import { Button, RadioGroup } from '@credalent/ui';
import { useState } from 'react';

// AIV-P2-100: the Teams call's transcript, above the upload it takes the place of. No artboard draws it (listed
// deviation): a line saying where it stands and one default button, as the panel's own.

/** How much of a speaker's first line is shown to tell them by: their words, as nobody's name is kept. */
const SAYS_MAX = 80;

export function TeamsTranscript({
  view,
  busy,
  canAnalyse,
  onFetch,
  onSpeaker,
  onAnalyse,
}: {
  view: TeamsTranscriptView;
  busy: boolean;
  /** No summary is being analysed or waits for a decision. */
  canAnalyse: boolean;
  onFetch: () => void;
  onSpeaker: (speaker: number) => void;
  onAnalyse: () => void;
}) {
  const t = useTranslations('interviewSummary.teams');
  const [speaker, setSpeaker] = useState('');
  const { status, lines, speakers } = view;
  return (
    <div className="flex flex-col items-start gap-3">
      {/* Stays mounted so a change of its text is announced. */}
      <output className="text-body text-text">{status ? t(`status.${status}`, { lines }) : ''}</output>
      {status === 'received' && speakers.length > 0 && (
        <>
          <RadioGroup
            legend={t('whoIsCandidate')}
            name="teams-candidate"
            options={speakers.map((each) => ({
              value: String(each.speaker),
              label: t('speaker', {
                n: each.speaker,
                says: each.says.length > SAYS_MAX ? `${each.says.slice(0, SAYS_MAX)}…` : each.says,
              }),
            }))}
            value={speaker}
            onValueChange={setSpeaker}
            disabled={busy}
          />
          <Button disabled={busy || !speaker || !canAnalyse} onClick={() => onSpeaker(Number(speaker))}>
            {t('analyse')}
          </Button>
        </>
      )}
      {status === 'received' && speakers.length === 0 && canAnalyse && (
        <Button disabled={busy} onClick={onAnalyse}>
          {t('analyse')}
        </Button>
      )}
      {status !== 'received' && status !== 'waiting' && (
        <Button disabled={busy} onClick={onFetch}>
          {t('get')}
        </Button>
      )}
    </div>
  );
}
