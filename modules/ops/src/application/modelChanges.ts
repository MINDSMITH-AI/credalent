import { redactSources, RELEASED_TEMPLATE_VERSIONS } from '@credalent/ai';
import type { AuditContract } from '@credalent/audit';
import { gulfDay } from '@credalent/i18n/gulf-day';
import {
  MODEL_REASON_MIN,
  MODEL_SENTENCE_MAX,
  MODEL_VERSION_FORM,
  ModelChangeError,
  type ModelChange,
  type NewModelChange,
} from '../domain/modelChanges.ts';

export interface ModelChangeStore {
  /** Newest release first. */
  list(): Promise<ModelChange[]>;
  /** The new row's id, or null when the version already has an entry. */
  add(change: NewModelChange & { createdBy: string; createdAt: Date }): Promise<string | null>;
  lock(id: string): Promise<ModelChange | null>;
  versionExists(version: string): Promise<boolean>;
  setSentence(id: string, sentence: string): Promise<void>;
  recordPlatform: AuditContract['recordPlatform'];
}

type Ports = {
  inTransaction<T>(work: (store: ModelChangeStore) => Promise<T>): Promise<T>;
  now(): Date;
};

// shortcut: a web address is recognised by its scheme, "www." or a common ending; a rarer ending passes. Widen it if one does.
const URL_SHAPE = /(?:https?:\/\/|\bwww\.)\S|\b[\w-]+\.(?:com|net|org|io|ai|co|ae|sa|dev|app|example)\b/i;

/** Text kept for good may name nobody's address: the AI platform's own redactor says what an email or phone is. */
// shortcut: emails, phone numbers and web addresses are refused, a person's name is not (the form asks not to write one);
// add name detection only if the owner asks for it.
function refuseIdentifiers(text: string, about?: 'reason'): void {
  const source = { id: 'S1', kind: 'job_description', text } as const;
  const [redacted] = redactSources([source], { names: [], emails: [], phones: [] }, false).sources;
  // A bare "@" too: the audit log refuses any value holding one.
  if (redacted?.text.includes('[EMAIL_') || text.includes('@')) throw new ModelChangeError('email', about);
  if (redacted?.text.includes('[PHONE_')) throw new ModelChangeError('phone', about);
  if (URL_SHAPE.test(text)) throw new ModelChangeError('url', about);
}

function sentenceOf(value: string): string {
  const sentence = value.trim().replace(/\s+/g, ' ');
  if (!sentence) throw new ModelChangeError('sentence_required');
  if (sentence.length > MODEL_SENTENCE_MAX) throw new ModelChangeError('sentence_long');
  refuseIdentifiers(sentence);
  return sentence;
}

export function modelChangeUseCases({ inTransaction, now }: Ports) {
  const checked = (input: NewModelChange): NewModelChange => {
    const version = input.version.trim();
    if (!MODEL_VERSION_FORM.test(version)) throw new ModelChangeError('version_form');
    const { releasedOn } = input;
    // A real calendar day: "2026-02-30" parses as March and does not round-trip.
    const day = new Date(`${releasedOn}T00:00:00Z`);
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== releasedOn)
      throw new ModelChangeError('date_required');
    if (releasedOn > gulfDay(now())) throw new ModelChangeError('date_future');
    const sentence = sentenceOf(input.sentence);
    const templateVersions = [...new Set(input.templateVersions)];
    if (templateVersions.some((v) => !RELEASED_TEMPLATE_VERSIONS.includes(v)))
      throw new ModelChangeError('prompt_unreleased');
    return { version, releasedOn, sentence, templateVersions };
  };
  return {
    list: () => inTransaction((store) => store.list()),
    /** The entry as it would be saved, after every check. Writes nothing. */
    preview: (input: NewModelChange) =>
      inTransaction(async (store) => {
        const change = checked(input);
        if (await store.versionExists(change.version)) throw new ModelChangeError('version_taken');
        return change;
      }),
    async add(input: NewModelChange, operatorId: string): Promise<void> {
      const change = checked(input);
      await inTransaction(async (store) => {
        const id = await store.add({ ...change, createdBy: operatorId, createdAt: now() });
        if (!id) throw new ModelChangeError('version_taken');
        await store.recordPlatform({
          actorId: operatorId,
          action: 'model_change.added',
          subject: { type: 'model_change', id },
          after: { modelVersion: change.version, modelSentence: change.sentence },
        });
      });
    },
    async correct(id: string, input: { sentence: string; reason: string }, operatorId: string): Promise<void> {
      const sentence = sentenceOf(input.sentence);
      const reason = input.reason.trim();
      if (reason.length < MODEL_REASON_MIN) throw new ModelChangeError('reason_required', 'reason');
      refuseIdentifiers(reason, 'reason');
      await inTransaction(async (store) => {
        const earlier = await store.lock(id);
        if (!earlier) throw new ModelChangeError('not_found');
        if (earlier.sentence === sentence) throw new ModelChangeError('unchanged');
        await store.setSentence(id, sentence);
        await store.recordPlatform({
          actorId: operatorId,
          action: 'model_change.corrected',
          subject: { type: 'model_change', id },
          note: reason,
          before: { modelVersion: earlier.version, modelSentence: earlier.sentence },
          after: { modelVersion: earlier.version, modelSentence: sentence },
        });
      });
    },
  };
}
