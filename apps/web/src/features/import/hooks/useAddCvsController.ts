import { useAddApplicantsController } from '@/features/add-applicants';
import { useLiveRefresh } from '@/features/evidence-profile';
import type { AddCvsView } from '../domain/addCvs.ts';

/**
 * Add CVs in Simple mode (AIV-P1-267): files dropped or chosen open the Add CVs dialog with them, its upload, check and
 * confirmation unchanged; while CVs are read the page refreshes its counts on its own (useLiveRefresh). A job with no CV
 * refreshes too: a save sent just before the page was opened may still be running (AIV-P1-579). Not under the open
 * dialog, whose own save refreshes the page.
 * shortcut: a job that already has CVs, all read, does not catch up with such a save; ask intake for saves in flight if
 * recruiters reload the page that soon after adding more.
 */
export function useAddCvsController(jobId: string, stage: AddCvsView['stage']) {
  const upload = useAddApplicantsController(jobId);
  useLiveRefresh(stage === 'reading' || (stage === 'empty' && !upload.open));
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
