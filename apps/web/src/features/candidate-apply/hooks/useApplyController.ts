import { useRef, useState } from 'react';
import { uploadDefaults, uploadFile } from '@/features/files';
import { acceptFor, type DirectUpload, type RequestUploadResult } from '@/features/files/domain/files.ts';
import {
  applyErrors,
  cvFileError,
  filledLinks,
  type ApplyModel,
  type ApplyPhase,
  type ApplyPrefill,
} from '../domain/apply.ts';
import * as actions from '../services/apply.ts';

/**
 * The apply form's fields, the CV's direct upload and the send (AIV-P3-008). The CV goes straight to Blob storage through
 * the files feature's `uploadFile`, under this form's own key (a random id made here, which the server ties to the account). The send is
 * validated here for the messages and again on the server. A refused send keeps everything typed; so does a session that ended, which
 * the form answers with a way to sign in, and the picker by saying the CV has to be chosen again.
 */
export function useApplyController(
  slug: string,
  email: string,
  prefill: ApplyPrefill,
  services: typeof actions = actions,
): ApplyModel {
  const [applyKey] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState<ApplyModel['values']>({ ...prefill, workLinks: ['', ''], consent: false });
  const [upload, setUpload] = useState<ApplyModel['upload']>({ phase: 'idle' });
  const [chosen, setChosen] = useState<ApplyModel['file']>(null);
  const [errors, setErrors] = useState<ApplyModel['errors']>({});
  const [failure, setFailure] = useState<ApplyModel['failure']>(null);
  const [closedOn, setClosedOn] = useState<string | null>(null);
  const [phase, setPhase] = useState<ApplyPhase>('editing');
  // The latest upload: an older one's results are dropped when a newer file is chosen.
  const run = useRef(0);
  // A ref, not state: two presses in one tick both see the state from before.
  const busy = useRef(false);

  const cvFileId = upload.phase === 'done' ? upload.fileId : null;
  const input = { slug, applyKey, shownEmail: email, ...values, cvFileId, consent: values.consent as true };

  async function send() {
    const found = applyErrors(input);
    setErrors(found ?? {});
    setFailure(null);
    if (found || busy.current) return;
    busy.current = true;
    setPhase('sending');
    const result = await services.sendApplication(input).catch(() => ({ ok: false, error: 'failed' }) as const);
    busy.current = false;
    if (result.ok) return setPhase('sent');
    setPhase('editing');
    // A CV the server will not take is shown at the picker and dropped, so the next send does not carry it.
    if (result.error === 'cvNotAccepted') {
      setUpload({ phase: 'error', message: 'notAccepted' });
      setChosen(null);
    } else {
      setFailure(result.error);
      setClosedOn(result.error === 'closed' ? result.closedOn : null);
    }
  }

  return {
    phase,
    values,
    errors,
    failure,
    closedOn,
    upload,
    accept: acceptFor('cv'),
    onChange: (field, value) => setValues((v) => ({ ...v, [field]: value })),
    onLink: (index, value) =>
      setValues((v) => ({ ...v, workLinks: v.workLinks.map((l, i) => (i === index ? value : l)) as [string, string] })),
    onConsent: (consent) => setValues((v) => ({ ...v, consent })),
    file: chosen,
    onRemoveFile() {
      // shortcut: Remove drops the reference, the uploaded CV stays in Blob; see the unsent-upload shortcut in modules/files/src/composition.ts.
      run.current++; // drops the running upload's results
      setUpload({ phase: 'idle' });
      setChosen(null);
    },
    onFile(file) {
      const mine = ++run.current;
      setFailure(null);
      const refused = cvFileError(file);
      if (refused) {
        setChosen(null);
        return setUpload({ phase: 'error', message: refused });
      }
      setChosen({ name: file.name, size: file.size });
      const alive = () => run.current === mine;
      let signedOut = false;
      const show = (next: DirectUpload) => {
        if (!alive()) return;
        setUpload(signedOut ? { phase: 'error', message: 'signedOut' } : next);
        if (signedOut) setFailure('accountNeeded');
      };
      const status = (answer: Awaited<ReturnType<typeof services.applyUploadStatus>>) => {
        signedOut = answer === 'accountNeeded';
        return answer === 'accountNeeded' ? null : answer;
      };
      setFailure(null);
      void uploadFile('cv', file, show, alive, {
        ...uploadDefaults,
        requestUpload: async (request) => {
          const ticket = await services.requestApplyUpload(slug, applyKey, request);
          if (ticket.ok || ticket.error !== 'accountNeeded') return ticket as RequestUploadResult;
          signedOut = true;
          return { ok: false, error: 'failed' };
        },
        completeUpload: async (fileId) => status(await services.completeApplyUpload(slug, applyKey, fileId)),
        uploadStatus: async (fileId) => status(await services.applyUploadStatus(slug, applyKey, fileId)),
      });
    },
    onSend: () => void send(),
    sentWithoutLinks: filledLinks(values.workLinks).length === 0,
  };
}
