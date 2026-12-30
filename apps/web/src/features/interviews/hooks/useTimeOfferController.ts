import { useTimeZone } from '@credalent/i18n/react';
import { useRef, useState } from 'react';
import { absoluteUrl, copyText } from '@/features/members';
import type { InterviewRow } from '../domain/interviews.ts';
import { zonedParts, zonedToUtc, type InterviewerOption } from '../domain/schedule.ts';
import { OFFER_TIMES_MAX, type TimeField, type TimeOfferView } from '../domain/timeOffer.ts';
import { previewTimeOffer, sendTimeOffer, withdrawTimeOffer } from '../services/timeOffer.ts';

const EMPTY: TimeField = { date: '', time: '' };

/**
 * "Let Huda pick a time" (AIV-P1-312): up to three times, starting from those "Find a time" suggests, then a preview the
 * server has checked, then Send, the only thing that writes. Closing before it sends nothing; while the server is asked it
 * does not close.
 */
export function useTimeOfferController(
  interviewers: InterviewerOption[],
  offers: TimeOfferView['offers'],
  services = { previewTimeOffer, sendTimeOffer, withdrawTimeOffer, copyText },
): TimeOfferView {
  const timeZone = useTimeZone();
  const [row, setRow] = useState<InterviewRow | null>(null);
  const [interviewerUserId, setInterviewer] = useState('');
  const [fields, setFields] = useState<TimeField[]>([]);
  const [problem, setProblem] = useState<TimeOfferView['problem']>(null);
  const [preview, setPreview] = useState<TimeOfferView['preview']>(null);
  const [done, setDone] = useState<TimeOfferView['done']>(null);
  const [copied, setCopied] = useState<TimeOfferView['copied']>(null);
  const [pending, setPending] = useState(false);
  const [withdrawing, setWithdrawing] = useState<InterviewRow | null>(null);
  const [withdrawError, setWithdrawError] = useState<TimeOfferView['withdraw']['error']>(null);
  const [withdrawn, setWithdrawn] = useState<InterviewRow | null>(null);
  // Which opening of the dialog this is, and whether it waits for the server; refs, as an answer reads them later.
  const opening = useRef(0);
  const waiting = useRef(false);

  /**
   * Asks the server for this opening of the dialog. Null when it was opened anew meanwhile.
   * SAFETY: a late answer is dropped: shown under another candidate's name, its link would book this one's interview.
   */
  async function ask<T>(request: () => Promise<T>): Promise<T | null> {
    const asked = opening.current;
    waiting.current = true;
    setPending(true);
    try {
      const answer = await request();
      return opening.current === asked ? answer : null;
    } catch (error) {
      if (opening.current !== asked) return null;
      throw error;
    } finally {
      if (opening.current === asked) {
        waiting.current = false;
        setPending(false);
      }
    }
  }

  return {
    offers,
    interviewers,
    row,
    onOpen(opened, times) {
      opening.current += 1;
      waiting.current = false;
      setPending(false);
      setRow(opened);
      setInterviewer(opened.interviewerUserId);
      setFields(
        Array.from({ length: OFFER_TIMES_MAX }, (_, i) => {
          const at = times[i];
          return at ? zonedParts(at, timeZone) : EMPTY;
        }),
      );
      setProblem(null);
      setPreview(null);
      setDone(null);
      setCopied(null);
    },
    onClose() {
      // The change may still land: closing now would be a false promise, and the link to copy would be lost.
      if (!waiting.current) setRow(null);
    },
    timeZone,
    interviewerUserId,
    onInterviewerChange(userId) {
      setInterviewer(userId);
      setProblem(null);
    },
    fields,
    onFieldChange(index, field) {
      setFields((now) => now.map((each, i) => (i === index ? { ...each, ...field } : each)));
      setProblem(null);
    },
    pending,
    problem,
    async onPreview() {
      if (!row) return;
      const filled = fields.filter(({ date, time }) => date || time);
      const times = filled.map(({ date, time }) => zonedToUtc(date, time, timeZone)?.toISOString());
      const whole = times.filter((at) => at !== undefined);
      if (!interviewerUserId) return setProblem({ status: 'refused', error: 'noInterviewer' });
      if (whole.length < times.length) return setProblem({ status: 'refused', error: 'pastTime' });
      if (waiting.current) return;
      try {
        const result = await ask(() =>
          services.previewTimeOffer({ interviewId: row.id, interviewerUserId, times: whole }),
        );
        if (!result) return;
        if (result.status === 'ready')
          setPreview({
            offerId: result.offerId,
            interviewerUserId,
            times: whole.toSorted(),
            linkReason: result.linkReason,
            expiresAt: result.expiresAt,
          });
        else setProblem(result);
      } catch {
        setProblem({ status: 'refused', error: 'failed' });
      }
    },
    preview,
    onBack() {
      setPreview(null);
      setProblem(null);
    },
    async onSend() {
      if (!row || !preview) return false;
      setProblem(null);
      const { offerId, times } = preview;
      const result = await ask(() =>
        services.sendTimeOffer({
          offerId,
          interviewId: row.id,
          interviewerUserId: preview.interviewerUserId,
          times,
        }),
      );
      if (!result) return true;
      if (result.status !== 'sent' && result.status !== 'linked') {
        // Back to the times, with the reason: a time may have gone since the preview.
        setPreview(null);
        setProblem(result);
        return false;
      }
      setDone({ link: result.status === 'linked' ? { url: absoluteUrl(result.path), reason: result.reason } : null });
      return true;
    },
    done,
    copied,
    onCopy() {
      if (done?.link)
        void services.copyText(done.link.url).then(
          () => setCopied('copied'),
          () => setCopied('failed'),
        );
    },
    withdraw: {
      row: withdrawing,
      error: withdrawError,
      done: withdrawn,
      onAsk(asked) {
        setWithdrawError(null);
        setWithdrawn(null);
        setWithdrawing(asked);
      },
      onCancel: () => setWithdrawing(null),
      async onConfirm() {
        if (!withdrawing) return;
        const result = await services.withdrawTimeOffer({ interviewId: withdrawing.id }).catch(() => 'failed' as const);
        if (result !== 'withdrawn') {
          setWithdrawError(result);
          // The preview says why when this throws, and stays open.
          throw new Error(result);
        }
        setWithdrawn(withdrawing);
        setWithdrawing(null);
      },
    },
  };
}
