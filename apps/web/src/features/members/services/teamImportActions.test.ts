import { deflateRawSync } from 'node:zlib';
import { ForbiddenError, TeamImportError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadTeamImport } from './teamImport.ts';
import { askForPlaces, bringList, fixListRow, sendList } from './teamImportActions.ts';

// AIV-P2-210, AIV-P2-211: the web app around the workspaces module's list: the file it reads and drops, the email it
// prepares, the links where none leaves, the support request, and what is logged. The list itself, the roles and the
// worker are tests/integration/src/team-import.test.ts. Synthetic cast.
const LIST = '0190d4a2-0000-7000-8000-00000000aaaa';
const [ONE, TWO] = ['0190d4a2-0000-7000-8000-000000000001', '0190d4a2-0000-7000-8000-000000000002'];
const ctx = { userId: 'u-ayesha', workspaceId: 'w1', role: 'admin', status: 'active', tx: {} };

const state = vi.hoisted(() => ({
  outbound: true,
  forbidden: false,
  seats: { lock: null, used: 4, limit: 10 } as { lock: object | null; used?: number; limit?: number | 'unlimited' },
  prepared: [] as { template: string; data: Record<string, unknown> }[],
  logged: [] as unknown[],
  /** Transactions open now. */
  open: 0,
  revalidated: 0,
}));
const list = vi.hoisted(() => ({
  read: vi.fn(),
  bring: vi.fn(async (_ctx: unknown, _input: unknown) => {}),
  fix: vi.fn(async (_ctx: unknown, _input: unknown) => {}),
  start: vi.fn(async (_ctx: unknown, _input: unknown) => {}),
  invite: vi.fn(),
  giveUp: vi.fn(async (_ctx: unknown, _rowId: string) => {}),
  askForPlaces: vi.fn(),
}));
const support = vi.hoisted(() => ({ create: vi.fn(async (_ctx: unknown, _input: unknown) => ({})) }));
const guard = () => {
  if (state.forbidden) throw new ForbiddenError();
};

vi.mock('@credalent/workspaces/composition', () => ({ createTeamImport: () => list }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({
    authorize: async () => guard(),
    getSettings: async () => ({ invitationDays: 7 }),
  }),
  inActiveWorkspace: async (fn: (c: typeof ctx) => Promise<unknown>) => {
    state.open += 1;
    try {
      return { value: await fn(ctx) };
    } catch (error) {
      if (error instanceof ForbiddenError)
        throw Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
      throw error;
    } finally {
      state.open -= 1;
    }
  },
}));
vi.mock('@/server/features', () => ({ featureState: async () => state.seats }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({}) }));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({}) }));
vi.mock('@/server/support', () => ({ getSupport: () => support }));
vi.mock('@/server/clock', () => ({ clock: () => new Date('2026-12-01T10:00:00Z') }));
vi.mock('@/server/notifications', () => ({
  getNotifications: () =>
    state.outbound
      ? {
          origin: 'https://credalent.example',
          notifications: {
            prepareEmail: async (
              _ctx: unknown,
              { template, data }: { template: string; data: (token: string) => Record<string, unknown> },
            ) => {
              state.prepared.push({ template, data: data('TOKEN') });
              return `sealed-${state.prepared.length}`;
            },
          },
        }
      : null,
  senderFor: async () => ({}),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => void (state.revalidated += 1) }));
vi.mock('@credalent/observability', async (actual) => ({
  ...(await actual<object>()),
  log: { error: (...args: unknown[]) => state.logged.push(args), warn: () => {}, info: () => {} },
}));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, {
    outbound: true,
    forbidden: false,
    seats: { lock: null, used: 4, limit: 10 },
    prepared: [],
    logged: [],
    revalidated: 0,
  });
  list.read.mockResolvedValue({
    id: LIST,
    rows: [
      { id: ONE, email: 'hala@example.com', role: 'Recruiter', problem: null, waiting: false },
      { id: TWO, email: 'omar@example.com', role: 'Admin', problem: null, waiting: false },
    ],
  });
});

const form = (name: string, content: string | Uint8Array<ArrayBuffer>) => {
  const data = new FormData();
  data.set('file', new File([content], name));
  return data;
};
/** One file in a zip whose headers are right, to be unpacked by the real reader. */
const zipOf = (name: string, content: Buffer): Uint8Array<ArrayBuffer> => {
  const packed = deflateRawSync(content);
  const local = Buffer.alloc(30 + name.length);
  local.write('PK\x03\x04', 'latin1');
  local.writeUInt16LE(name.length, 26);
  local.write(name, 30);
  const listed = Buffer.alloc(46 + name.length);
  listed.write('PK\x01\x02', 'latin1');
  listed.writeUInt16LE(8, 10);
  listed.writeUInt32LE(packed.length, 20);
  listed.writeUInt16LE(name.length, 28);
  listed.write(name, 46);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(local.length + packed.length, 16);
  return new Uint8Array(Buffer.concat([local, packed, listed, end]));
};
const CSV = 'Name,Email,Role,Group\r\n=HYPERLINK(1),Hala@example.com,Recruiter,\r\n';

describe('Bring the list', () => {
  it('stores the rows only: what the module gets holds no file and no bytes', async () => {
    expect(await bringList(form('January.csv', CSV))).toEqual({ ok: true });
    expect(list.bring.mock.calls[0]?.[1]).toEqual({
      fileName: 'January.csv',
      people: [{ name: '=HYPERLINK(1)', email: 'hala@example.com', role: 'Recruiter', groupName: '' }],
    });
  });

  it.each([
    ['over 2 MB', 'list.csv', new Uint8Array(2 * 1024 * 1024 + 1), 'tooLarge'],
    ['over 500 rows', 'list.csv', `Email\r\n${'a@example.com\r\n'.repeat(501)}`, 'tooLarge'],
    ['a PDF', 'list.pdf', '%PDF-1.7', 'unsupported'],
    ['a PDF named .xlsx', 'list.xlsx', '%PDF-1.7', 'unsupported'],
    ['without an Email column', 'list.csv', 'Name,Role\r\nHala M,Recruiter\r\n', 'noEmail'],
    ['empty', 'list.csv', '', 'empty'],
  ])('a file %s is refused with its reason and nothing is stored', async (_case, name, content, error) => {
    expect(await bringList(form(name, content))).toEqual({ ok: false, error });
    expect(list.bring).not.toHaveBeenCalled();
  });

  it('a workbook that unpacks past the list’s own limit is refused', async () => {
    const zip = zipOf('xl/worksheets/sheet1.xml', Buffer.alloc(6 * 1024 * 1024, ' '));
    expect(zip.length).toBeLessThan(10_000);
    expect(await bringList(form('list.xlsx', zip))).toEqual({ ok: false, error: 'unsupported' });
  });

  it('the file is read with no transaction open', async () => {
    const openThen: number[] = [];
    const read = File.prototype.arrayBuffer;
    const spy = vi.spyOn(File.prototype, 'arrayBuffer').mockImplementation(function (this: File) {
      openThen.push(state.open);
      return read.call(this);
    });
    expect(await bringList(form('January.csv', CSV))).toEqual({ ok: true });
    expect(openThen).toEqual([0]);
    spy.mockRestore();
  });

  it('no file at all is refused', async () => {
    expect(await bringList(new FormData())).toEqual({ ok: false, error: 'unsupported' });
  });

  // SAFETY: mutation check: removed the authorize call from bringList -> this test failed (the file was opened)
  it('a refused role gets the 403 page before its file is opened', async () => {
    state.forbidden = true;
    const data = form('January.csv', CSV);
    const opened = vi.spyOn(File.prototype, 'arrayBuffer');
    await expect(bringList(data)).rejects.toThrow();
    expect(opened).not.toHaveBeenCalled();
    expect(list.bring).not.toHaveBeenCalled();
  });

  it('a failure logs its kind only, never an address, a name or the file', async () => {
    list.bring.mockRejectedValueOnce(new Error('duplicate hala@example.com in January.csv'));
    expect(await bringList(form('January.csv', CSV))).toEqual({ ok: false, error: 'failed' });
    expect(state.logged).toHaveLength(1);
    expect(JSON.stringify(state.logged)).not.toMatch(/hala|HYPERLINK|January/i);
  });
});

describe('Check', () => {
  it('a fix is validated, then given to the module; a list that changed says so', async () => {
    expect(await fixListRow({ listId: LIST, rowId: ONE, fix: { email: ' Noura@Example.com ' } })).toEqual({ ok: true });
    expect(list.fix.mock.calls[0]?.[1]).toEqual({ listId: LIST, rowId: ONE, fix: { email: 'noura@example.com' } });
    list.fix.mockRejectedValueOnce(new TeamImportError('changed'));
    expect(await fixListRow({ listId: LIST, rowId: ONE, fix: { leaveOut: true } })).toEqual({
      ok: false,
      error: 'changed',
    });
    for (const fix of [{ email: 'noura@example' }, { role: 'owner' }, { role: 'interviewer' }, {}])
      expect(await fixListRow({ listId: LIST, rowId: ONE, fix: fix as never })).toEqual({ ok: false, error: 'failed' });
    expect(list.fix).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['short', { lock: null, used: 9, limit: 10 }, { limit: 10, used: 9, need: 2, first: 1, short: 1 }],
    ['over', { lock: {}, used: 12, limit: 10 }, { limit: 10, used: 12, need: 2, first: 0, short: 2 }],
    ['not in the plan', { lock: {} }, { limit: 0, used: 0, need: 2, first: 0, short: 2 }],
    ['unlimited', { lock: null, limit: 'unlimited' as const }, null],
    ['the pilot', { lock: null }, null],
  ])('places: %s', async (_case, seats, places) => {
    state.seats = seats;
    expect((await loadTeamImport(ctx as never)).places).toEqual(places);
  });
});

describe('Send', () => {
  it('prepares one email per role with the link and the day it stops, and starts exactly those rows', async () => {
    expect(await sendList({ listId: LIST, rowIds: [ONE, TWO] })).toEqual({ ok: true, links: null });
    expect(state.prepared).toEqual(
      ['recruiter', 'admin'].map((role) => ({
        template: 'member-invitation',
        data: {
          role,
          scope: null,
          expiresAt: new Date('2026-12-08T10:00:00Z'),
          link: 'https://credalent.example/invite?token=TOKEN',
        },
      })),
    );
    expect(list.start).toHaveBeenCalledWith(ctx, {
      listId: LIST,
      rowIds: [ONE, TWO],
      emails: { recruiter: 'sealed-1', admin: 'sealed-2' },
    });
    expect(list.invite).not.toHaveBeenCalled();
  });

  it('a refused send invites nobody', async () => {
    state.outbound = false;
    list.start.mockRejectedValueOnce(new TeamImportError('places'));
    expect(await sendList({ listId: LIST, rowIds: [ONE] })).toEqual({ ok: false, error: 'places' });
    expect(list.invite).not.toHaveBeenCalled();
    expect(await sendList({ listId: LIST, rowIds: [] })).toEqual({ ok: false, error: 'failed' });
  });

  it('where no email leaves, each link comes back once; a person who could not be invited stays and says so', async () => {
    state.outbound = false;
    list.invite.mockRejectedValueOnce(new Error('could not store hala@example.com')).mockResolvedValueOnce({
      invitation: { email: 'omar@example.com', expiresAt: new Date('2026-12-08T10:00:00Z') },
      token: 'w1.t2',
    });
    expect(await sendList({ listId: LIST, rowIds: [ONE, TWO] })).toEqual({
      ok: true,
      links: [{ email: 'omar@example.com', expiresAt: '2026-12-08T10:00:00.000Z', path: '/invite?token=w1.t2' }],
    });
    expect(list.start.mock.calls[0]?.[1]).toMatchObject({ emails: null });
    expect(list.giveUp.mock.calls.map(([, rowId]) => rowId)).toEqual([ONE]);
    expect(JSON.stringify(state.logged)).not.toContain('hala');
  });
});

describe('Links that stop half way', () => {
  const made = {
    invitation: { email: 'hala@example.com', expiresAt: new Date('2026-12-08T10:00:00Z') },
    token: 'w1.t1',
  };
  const soFar = {
    ok: true,
    stopped: true,
    links: [{ email: 'hala@example.com', expiresAt: '2026-12-08T10:00:00.000Z', path: '/invite?token=w1.t1' }],
  };

  it('a sender refused half way still gets the links made so far, and the page is not read again', async () => {
    state.outbound = false;
    list.invite.mockResolvedValueOnce(made).mockRejectedValueOnce(new ForbiddenError());
    expect(await sendList({ listId: LIST, rowIds: [ONE, TWO] })).toEqual(soFar);
    expect(state.revalidated).toBe(0);
  });

  it('and so when nothing can be stored any more', async () => {
    state.outbound = false;
    list.invite.mockResolvedValueOnce(made).mockRejectedValueOnce(new Error('down'));
    list.giveUp.mockRejectedValueOnce(new Error('down'));
    expect(await sendList({ listId: LIST, rowIds: [ONE, TWO] })).toEqual(soFar);
  });
});

describe('Scenario: Ask for more places', () => {
  it('raises one support request with the number and the workspace id, under the list’s own key', async () => {
    list.askForPlaces.mockImplementationOnce(
      async (_ctx: unknown, listId: string, raise: (places: number, id: string) => Promise<unknown>) => {
        await raise(3, listId);
      },
    );
    expect(await askForPlaces({ listId: LIST })).toEqual({ ok: true });
    const request = support.create.mock.calls[0]?.[1];
    expect(request).toEqual({
      requestKey: LIST,
      subject: 'account',
      title: '3 more places for our team',
      text: 'We are adding a list of new people and need 3 more places. Workspace: w1',
      stuck: 'slow',
      context: { page: '/app/settings/members/import' },
    });
    expect(JSON.stringify(request)).not.toMatch(/@|hala|omar/i);
  });
});
