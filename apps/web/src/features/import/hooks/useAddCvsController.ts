import { useAddApplicantsController } from '@/features/add-applicants';
import { useLiveRefresh } from '@/features/evidence-profile';
import type { AddCvsView } from '../domain/addCvs.ts';

/**
 * Add CVs in Simple mode (AIV-P1-267): files dropped or chosen open the Add CVs dialog with them, its upload, check and
 * confirmation unchanged; while CVs are assessed, or while it is empty, the page refreshes its counts on its own
 * (useLiveRefresh).
 */
export function useAddCvsController(jobId: string, stage: AddCvsView['stage']) {
  const upload = useAddApplicantsController(jobId);
  useLiveRefresh(stage === 'reading');
  // A page loaded while a save is still running finds no CV yet (AIV-P1-579). A loop of its own, so the time the page
  // stood empty is not taken from the reading's. Not under an open dialog: a refresh that fails replaces the page, which
  // discards the CVs uploaded and not yet added.
  // shortcut: a reload in the second a later save runs, on a job that already has CVs, still shows the older count until
  // the next reload; refresh in every stage if recruiters meet it. An idle empty job reads its data every 5 s for up to 15
  // minutes; shorten that if the web app's load shows it.
  useLiveRefresh(stage === 'empty' && !upload.open);
  return {
    upload,
    onFiles(files: File[]) {
      upload.onOpenChange(true);
      upload.onSelectCvs(files);
    },
    onFolder(files: Parameters<typeof upload.onSelectFolder>[0]) {
      upload.onOpenChange(true);
      upload.onSelectFolder(files);
    },
  };
}
