import { useEffect, useRef, useState } from 'react';
import type { LinkDialogView, OutlookFolderAnswers } from '../domain/outlook.ts';

const REFRESH_MS = 5000;

/**
 * "Link a folder" (AIV-P2-174): pick one folder, see the count, confirm. While the first import runs the page is read
 * again every few seconds.
 */
export function useOutlookFolderController(
  jobId: string,
  services: OutlookFolderAnswers,
  importing: boolean,
  onRefresh: () => void,
) {
  const [open, setOpen] = useState(false);
  const [folders, setFolders] = useState<LinkDialogView['folders']>(null);
  const [folderId, setFolderId] = useState('');
  const [preview, setPreview] = useState<LinkDialogView['preview']>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<LinkDialogView['problem']>(null);
  const [stopOpen, setStopOpen] = useState(false);
  // The folder asked about last: a slower answer about another one is dropped.
  const asked = useRef('');

  const refresh = useRef(onRefresh);
  useEffect(() => {
    refresh.current = onRefresh;
  });
  useEffect(() => {
    if (!importing) return;
    const timer = setInterval(() => refresh.current(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [importing]);

  const dialog: LinkDialogView = {
    open,
    onOpenChange(next) {
      if (pending) return;
      setOpen(next);
      setFolders(null);
      setFolderId('');
      setPreview(null);
      setConfirmed(false);
      setProblem(null);
      asked.current = '';
      if (!next) return;
      void services.folders(jobId).then(
        (answer) => ('problem' in answer ? setProblem(answer.problem) : setFolders(answer.folders)),
        () => setProblem('failed'),
      );
    },
    folders,
    folderId,
    onFolderChange(next) {
      setFolderId(next);
      setPreview(null);
      setConfirmed(false);
      setProblem(null);
      asked.current = next;
      if (!next) return;
      void services.preview(jobId, next).then(
        (answer) => {
          if (asked.current !== next) return;
          if ('problem' in answer) setProblem(answer.problem);
          else setPreview(answer);
        },
        () => asked.current === next && setProblem('failed'),
      );
    },
    preview,
    confirmed,
    onConfirmedChange: setConfirmed,
    pending,
    problem,
    onImport() {
      // The confirmation is the recruiter's own tick, on a folder whose count they saw.
      if (!confirmed || !preview || pending) return;
      setPending(true);
      setProblem(null);
      void services
        .link(jobId, folderId)
        .then(
          (answer) => {
            if (answer) setProblem(answer.problem);
            else {
              setOpen(false);
              onRefresh();
            }
          },
          () => setProblem('failed'),
        )
        .finally(() => setPending(false));
    },
  };

  return {
    dialog,
    stop: {
      open: stopOpen,
      onOpenChange: setStopOpen,
      async onConfirm() {
        await services.unlink(jobId);
        // Or it opens again over the next folder that is linked.
        setStopOpen(false);
        onRefresh();
      },
    },
  };
}
