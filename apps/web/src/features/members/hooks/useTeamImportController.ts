import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { usePolling } from '@/features/polling';
import {
  LIST_MAX_BYTES,
  LIST_PAGE_SIZE,
  LIST_ROLE_CHOICES,
  listEmail,
  type BringResult,
  type FixRowInput,
  type ListFilter,
  type ListRow,
  type TeamImportData,
  type TeamImportPageView,
} from '../domain/teamImport.ts';
import type { InviteLink } from '../domain/members.ts';
import { askForPlaces, bringList, fixListRow, sendList } from '../services/teamImportActions.ts';
import { useCopyLink } from './useCopyLink.ts';

const POLL_MS = 2000;

/**
 * "Add many at once" (AIV-P2-210, AIV-P2-211): the file, the list's filter and page, one row's fix at a time, the
 * preview of who is sent, and the ask for more places. The list itself stays on the server: every action reads the page
 * again, and while a send runs the page asks every two seconds.
 */
export function useTeamImportController({ list, places }: TeamImportData): TeamImportPageView {
  const router = useRouter();
  const [pending, run] = usePending();
  const [error, setError] = useState<TeamImportPageView['error']>(null);
  const [filter, setFilter] = useState<ListFilter>('all');
  const [page, setPage] = useState(0);
  const [said, setSaid] = useState<TeamImportPageView['said']>(null);
  const [fixing, setFixing] = useState<TeamImportPageView['fixing']>(null);
  const [previewed, setPreviewed] = useState<string[] | null>(null);
  const [links, setLinks] = useState<InviteLink[] | null>(null);
  const [linkPage, setLinkPage] = useState(0);
  // A send finishes long after its action: said once, to the page that started it or saw it run.
  const [watching, setWatching] = useState(!!list?.sending);
  const copy = useCopyLink();
  usePolling(!!list?.sending, () => router.refresh(), POLL_MS);

  const rows = list?.rows ?? [];
  // A person the last send left out can be sent again as they are, and is to be looked at first.
  const canSend = rows.filter((row) => row.problem === null && !row.waiting);
  const ready = canSend.filter((row) => row.notSent === null);
  const look = rows.filter((row) => row.problem !== null || row.notSent !== null);
  const shown = filter === 'all' ? rows : look;
  const pages = Math.max(1, Math.ceil(shown.length / LIST_PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  // The rows go in list order: with places short, only as many as fit.
  const sendable = places ? canSend.slice(0, places.first) : canSend;
  const chosen = previewed && rows.filter((row) => previewed.includes(row.id));

  /** One action at a time; whether it went through, with its refusal shown. */
  const act = async <R extends BringResult>(
    action: () => Promise<R>,
    // A call whose answer never came reads as any other failure, unless it may have gone through.
    unanswered: 'failed' | 'lost' = 'failed',
  ): Promise<Extract<R, { ok: true }> | null> => {
    setError(null);
    setSaid(null);
    setWatching(false);
    const result = await run<BringResult | typeof unanswered>(() => action().catch(() => unanswered));
    if (!result) return null;
    if (typeof result === 'string') setError(result);
    else if (result.ok) return result as Extract<R, { ok: true }>;
    else setError(result.error);
    return null;
  };
  const onFix = async (row: Pick<ListRow, 'id'>, person: string, fix: FixRowInput['fix']) => {
    if (!list || !(await act(() => fixListRow({ listId: list.id, rowId: row.id, fix })))) return false;
    setSaid({ what: 'leaveOut' in fix ? 'leftOut' : 'corrected', person });
    return true;
  };

  return {
    list,
    places,
    pending,
    error,
    finished: watching && list && !list.sending && list.sentCount > 0 ? list.sentCount : null,
    onFile: (file) => {
      // A file far over the limit never reaches the server, which checks the size again.
      if (file.size > LIST_MAX_BYTES) return setError('tooLarge');
      const form = new FormData();
      form.set('file', file);
      setLinks(null);
      void act(() => bringList(form)).then((brought) => {
        if (!brought) return;
        setFilter('all');
        setPage(0);
      });
    },
    filter,
    onFilter: (next) => {
      setFilter(next);
      setPage(0);
    },
    counts: { all: rows.length, ready: ready.length, look: look.length },
    sendable: sendable.length,
    rows: shown.slice(current * LIST_PAGE_SIZE, (current + 1) * LIST_PAGE_SIZE),
    total: shown.length,
    page: current,
    pages,
    onPage: setPage,
    onFix,
    said,
    fixing,
    onFixing: setFixing,
    onSaveFixing: async () => {
      if (!fixing) return false;
      const role = LIST_ROLE_CHOICES.find((each) => each === fixing.value);
      if (fixing.kind === 'correct' ? !listEmail.safeParse(fixing.value).success : !role) {
        setFixing({ ...fixing, invalid: true });
        return false;
      }
      const fixed = await onFix(fixing.row, fixing.person, role ? { role } : { email: fixing.value });
      if (fixed) setFixing(null);
      return fixed;
    },
    preview: chosen && {
      count: chosen.length,
      roles: LIST_ROLE_CHOICES.map((role) => ({
        role,
        count: chosen.filter((row) => row.role === role).length,
      })).filter(({ count }) => count > 0),
      after: places && places.used + chosen.length,
    },
    onPreview: () => {
      setError(null);
      if (sendable.length > 0) setPreviewed(sendable.map((row) => row.id));
    },
    onClosePreview: () => setPreviewed(null),
    onConfirm: async () => {
      if (!list || !previewed) return false;
      const sent = await act(() => sendList({ listId: list.id, rowIds: previewed }), 'lost');
      if (!sent) {
        // Whatever happened, the page shows the list as it is now.
        router.refresh();
        return false;
      }
      if (sent.stopped) setError('stopped');
      else setWatching(true);
      setLinks(sent.links);
      setLinkPage(0);
      setPreviewed(null);
      return true;
    },
    onAsk: () => {
      if (list) void act(() => askForPlaces({ listId: list.id }));
    },
    links: links?.length
      ? {
          rows: links.slice(linkPage * LIST_PAGE_SIZE, (linkPage + 1) * LIST_PAGE_SIZE).map(copy),
          page: linkPage,
          pages: Math.ceil(links.length / LIST_PAGE_SIZE),
          onPage: setLinkPage,
          copied: links.map((link) => copy(link).copied).find((outcome) => outcome !== null) ?? null,
        }
      : null,
  };
}
