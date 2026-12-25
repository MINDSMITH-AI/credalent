import { useAddApplicantsController } from '@/features/add-applicants';
import { useLiveRefresh } from '@/features/evidence-profile';
import type { AddCvsView } from '../domain/addCvs.ts';

/**
 * Add CVs in Simple mode (AIV-P1-267): files dropped or chosen open the Add CVs dialog with them, its upload, check and
 * confirmation unchanged; while CVs are assessed the page refreshes its counts on its own (useLiveRefresh).
 */
export function useAddCvsController(jobId: string, stage: AddCvsView['stage']) {
  const upload = useAddApplicantsController(jobId);
  useLiveRefresh(stage === 'reading');
  // A page loaded while a save is still running finds no CV yet (AIV-P1-579). A loop of its own, so the time the page
  // stood empty is not taken from the reading's.
  // shortcut: a reload in the second a later save runs, on a job that already has CVs, still shows the older count until
  // the next reload; refresh in every stage if recruiters meet it.
  useLiveRefresh(stage === 'empty');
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
