import { useRef, useState } from 'react';
import type { PreviewPerson, RequestPreviewView } from '../domain/request.ts';
import type * as actions from '../services/evidenceRequest.ts';

/**
 * The people in the preview and their messages: an edit is saved on the draft when the field loses focus, and an
 * unchanged field saves nothing.
 */
export function useRequestPeople(services: Pick<typeof actions, 'saveEvidenceRequestMessage'>) {
  const [people, setPeople] = useState<RequestPreviewView['people']>([]);
  const [saved, setSaved] = useState<boolean | null>(null);
  // The text last saved (or first shown) per draft.
  const kept = useRef(new Map<string, string>());
  const change = (requestId: string, with_: Partial<PreviewPerson>) =>
    setPeople((all) => all.map((p) => (p.requestId === requestId ? { ...p, ...with_ } : p)));
  return {
    people,
    saved,
    clearSaved: () => setSaved(null),
    show(next: PreviewPerson[]) {
      for (const person of next) kept.current.set(person.requestId, person.message);
      setPeople(next);
    },
    onMessageChange: (requestId: string, message: string) => change(requestId, { message }),
    async onMessageBlur(requestId: string) {
      const message = people.find((p) => p.requestId === requestId)?.message;
      if (message === undefined || message.trim() === '' || message === kept.current.get(requestId)) return;
      const { ok } = await services.saveEvidenceRequestMessage({ requestId, message }).catch(() => ({ ok: false }));
      if (ok) kept.current.set(requestId, message);
      setSaved(ok);
    },
    onListedProfileChange: (requestId: string, included: boolean) => change(requestId, { listedProfile: included }),
  };
}
