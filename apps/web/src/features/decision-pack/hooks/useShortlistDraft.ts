import { useState } from 'react';
import { NOTE_MAX, RECIPIENTS_MAX } from '../domain/pack.ts';
import { defaultTicks, recipientErrors, type SendPage, type SendView } from '../domain/send.ts';

/**
 * What the recruiter is about to send (AIV-P1-268): ticks start on everyone suggested "Interview", the job's hiring
 * owner is the first recipient, the first answer-by day is chosen and the reminder is on where email leaves. Every tick
 * and field is a draft; nothing here sends.
 */
export function useShortlistDraft(page: SendPage) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(defaultTicks(page.rows)));
  // "Recommend to the client" (AIV-P1-471): nobody by default; unticking someone takes their recommendation with them.
  const [recommended, setRecommended] = useState<ReadonlySet<string>>(() => new Set());
  const [everyone, setEveryone] = useState(false);
  const [nextKey, setNextKey] = useState(1);
  const [recipients, setRecipients] = useState<SendView['recipients']>(() => [
    page.recipient ? { key: 0, ...page.recipient, owner: true } : { key: 0, name: '', email: '', owner: false },
  ]);
  const [answerBy, setAnswerBy] = useState(page.answerBy[0] ?? '');
  const [remind, setRemind] = useState(page.outbound);
  const [note, setNote] = useState('');

  // Send stays off until no field lacks anything (AIV-P1-477); a field says so only once it was left (AIV-P1-801).
  const errors = recipientErrors(recipients);
  const [left, setLeft] = useState<ReadonlySet<string>>(() => new Set());
  const wasLeft = (i: number, field: 'name' | 'email') => left.has(`${recipients[i]?.key}:${field}`);
  const noteTooLong = note.trim().length > NOTE_MAX;
  // In rank order, as the page lists them.
  const candidateIds = page.rows.filter((r) => ticked.has(r.candidateId)).map((r) => r.candidateId);
  const view: Pick<
    SendView,
    | 'ticked'
    | 'onTick'
    | 'recommended'
    | 'onRecommend'
    | 'everyone'
    | 'onEveryone'
    | 'recipients'
    | 'onRecipientChange'
    | 'onRecipientBlur'
    | 'onAdd'
    | 'onRemove'
    | 'errors'
    | 'answerBy'
    | 'onAnswerBy'
    | 'remind'
    | 'onRemind'
    | 'note'
    | 'onNote'
    | 'noteTooLong'
  > = {
    ticked,
    onTick: (id, on) => {
      setTicked((current) => toggled(current, id, on));
      if (!on) setRecommended((current) => toggled(current, id, false));
    },
    recommended,
    onRecommend: (id, on) => setRecommended((current) => toggled(current, id, on)),
    everyone,
    onEveryone: () => setEveryone((on) => !on),
    recipients,
    onRecipientChange(index, field, value) {
      setRecipients((rows) =>
        rows.map((r, i) => (i === index ? { ...r, [field]: value, owner: field === 'email' ? false : r.owner } : r)),
      );
    },
    onRecipientBlur: (index, field) =>
      setLeft((current) => toggled(current, `${recipients[index]?.key}:${field}`, true)),
    onAdd:
      recipients.length < RECIPIENTS_MAX
        ? () => {
            setRecipients((rows) => [...rows, { key: nextKey, name: '', email: '', owner: false }]);
            setNextKey(nextKey + 1);
          }
        : null,
    onRemove(index) {
      setRecipients((rows) => rows.filter((_, i) => i !== index));
    },
    errors: errors.map(({ name, email }, i) => ({
      ...(name && wasLeft(i, 'name') && { name }),
      ...(email && wasLeft(i, 'email') && { email }),
    })),
    answerBy,
    onAnswerBy: setAnswerBy,
    remind,
    onRemind: setRemind,
    note,
    onNote: setNote,
    noteTooLong,
  };
  const recipientsComplete = errors.every((e) => Object.keys(e).length === 0);
  return {
    view: { ...view, recipientIncomplete: !recipientsComplete },
    /** Someone ticked, every recipient complete and the note within its limit. */
    complete: ticked.size > 0 && recipientsComplete && !noteTooLong,
    candidateIds,
    /** What "Send" sends, less the job and the reason. */
    input: {
      candidateIds,
      // From the same rows, so a person who left the ranking is neither sent nor recommended.
      recommended: candidateIds.filter((id) => recommended.has(id)),
      recipients: recipients.map(({ name, email }) => ({ name, email })),
      answerBy,
      remind,
      note,
    },
  };
}

const toggled = (current: ReadonlySet<string>, id: string, on: boolean) => {
  const next = new Set(current);
  if (on) next.add(id);
  else next.delete(id);
  return next;
};
