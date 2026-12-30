// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestDetail, RequestRow } from '@/features/support/domain/help.ts';
import { rememberPage } from '@/features/support/index.ts';
import HelpError from './error.tsx';
import HelpLoading from './loading.tsx';
import { HelpClient } from './HelpClient.tsx';
import { NewRequestClient } from './new/NewRequestClient.tsx';
import { RequestClient } from './[requestId]/RequestClient.tsx';

// AIV-P2-185, AIV-P2-186: the three help screens with their controllers; the server actions are stood in for. What the
// server allows is tests/integration/src/support-web.test.ts. Synthetic cast only (personas.md).

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
const actions = vi.hoisted(() => ({
  sendRequest: vi.fn(),
  sendReply: vi.fn(),
  removeText: vi.fn(),
  answerSolved: vi.fn(),
  closeRequest: vi.fn(),
  rateRequest: vi.fn(),
  followProblem: vi.fn(),
}));
vi.mock('@/features/support/services/actions.ts', () => actions);
vi.mock('@/features/status-page/services/reportClientError.ts', () => ({ reportClientError: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const intl = await intlConfig('en', 'Asia/Dubai');
const show = (ui: ReactNode) => render(<IntlProvider {...intl}>{ui}</IntlProvider>);
const clean = async (container: Element) => expect((await axe.run(container)).violations).toEqual([]);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

const row: RequestRow = {
  id: '0190d4a2-0000-7000-8000-00000000d001',
  number: 'CR-2041',
  title: '10 evidence requests bounced',
  standing: 'fixed',
  updatedAt: new Date('2026-11-24T04:20:00Z'),
};
const list = { admin: false, rows: [row], total: 1, page: 1, pageSize: 10, problems: [] };

describe('Help and support', () => {
  it('greets by name, gives the hours, and opens and searches the common answers', async () => {
    const user = userEvent.setup();
    const { container } = show(<HelpClient firstName="Layla" {...list} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('How can we help, Layla?');
    expect(screen.getByText(/Monday to Friday, 09:00 to 18:00\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ask us' }).getAttribute('href')).toBe('/app/help/new');
    const answer = button('An email may not have arrived');
    expect(answer.getAttribute('aria-expanded')).toBe('false');
    answer.focus();
    await user.keyboard('{Enter}');
    expect(answer.getAttribute('aria-expanded')).toBe('true');
    await user.type(screen.getByRole('searchbox', { name: 'Search for help' }), 'weight');
    expect(screen.queryByRole('button', { name: 'An email may not have arrived' })).toBeNull();
    expect(button('Change a weight after approval')).toBeTruthy();
    await user.type(screen.getByRole('searchbox'), ' payroll');
    expect(screen.getByText(/No common answer matches/)).toBeTruthy();
    await clean(container);
  });

  it('lists number, title, a status with its word, date and Open', () => {
    show(<HelpClient firstName={null} {...list} />);
    const cells = within(screen.getAllByRole('row')[1] as HTMLElement).getAllByRole('cell');
    expect(cells.map((c) => c.textContent)).toEqual([
      'CR-2041',
      '10 evidence requests bounced',
      'Fixed, please check',
      expect.stringContaining('2026'),
      'Open',
    ]);
    expect(screen.getByRole('link', { name: 'Open CR-2041' }).getAttribute('href')).toBe(`/app/help/${row.id}`);
  });

  it('with no request says so and offers "New request"', async () => {
    const { container } = show(<HelpClient firstName="Huda" {...list} rows={[]} total={0} />);
    expect(screen.getByText('You have not sent a request yet.')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'New request' })).toHaveLength(1);
    await clean(container);
  });

  it('pages 10 at a time by address', () => {
    show(<HelpClient firstName="Omar" {...list} admin total={23} />);
    expect(screen.getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe('/app/help?page=2');
    expect(screen.getByText('As an admin you also see the requests of everyone in this workspace.')).toBeTruthy();
  });
});

describe('loading and failed', () => {
  it('shows placeholders while loading, and a failed load offers "Try again"', async () => {
    const loading = show(await HelpLoading());
    expect(loading.container.querySelector('[aria-busy=true]')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Loading help…');
    await clean(loading.container);
    cleanup();
    const retry = vi.fn();
    const failed = show(<HelpError error={new Error('Synthetic')} retry={retry} />);
    await userEvent.click(button('Try again'));
    expect(retry).toHaveBeenCalledOnce();
    await clean(failed.container);
  });
});

const fill = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByRole('textbox', { name: 'In a few words' }), 'Emails bounced');
  await user.type(screen.getByRole('textbox', { name: 'What happened?' }), 'Synthetic: all came back.');
};

describe('Ask for help', () => {
  it('shows what will be added, the answer time and what not to type, with no picture upload', async () => {
    const user = userEvent.setup();
    rememberPage('/app/jobs/0190d4a2-0000-7000-8000-00000000c001/evidence?q=Sara');
    const { container } = show(<NewRequestClient problems={[]} />);
    await user.click(screen.getByRole('radio', { name: /Yes, but it is slow/ }));
    expect(screen.getByRole('radio', { name: /Answer in 4 hours/ })).toHaveProperty('checked', true);
    expect(screen.getByText('/app/jobs/[id]/evidence')).toBeTruthy();
    expect(screen.getByText('Do not type candidate names, contact details or scores.')).toBeTruthy();
    expect(container.querySelector('input[type=file]')).toBeNull();
    await clean(container);
  });

  it('names a missing title, moves focus to it and sends nothing', async () => {
    const user = userEvent.setup();
    show(<NewRequestClient problems={[]} />);
    await user.type(screen.getByRole('textbox', { name: 'What happened?' }), 'Synthetic.');
    await user.click(button('Send request'));
    const title = screen.getByRole('textbox', { name: 'In a few words' });
    expect(await screen.findByText('Say what it is about in a few words.')).toBeTruthy();
    expect(title.getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(actions.sendRequest).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: made the request key anew on each submit -> this test failed
  it('keeps the text when sending fails; "Try again" sends the same request once, then opens it', async () => {
    const user = userEvent.setup();
    actions.sendRequest.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(row.id);
    show(<NewRequestClient problems={[]} />);
    await fill(user);
    await user.click(button('Send request'));
    expect((await screen.findByRole('alert')).textContent).toBe('We could not send it. Your text is still here.');
    expect(screen.getByRole('textbox', { name: 'What happened?' })).toHaveProperty(
      'value',
      'Synthetic: all came back.',
    );
    await user.dblClick(button('Try again'));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/app/help/${row.id}`));
    expect(actions.sendRequest).toHaveBeenCalledTimes(2);
    const [first, second] = actions.sendRequest.mock.calls.map(([input]) => input.requestKey);
    expect(second).toBe(first);
  });
});

const detail: RequestDetail = {
  id: row.id,
  number: 'CR-2041',
  title: '10 evidence requests bounced',
  status: 'working',
  waiting: true,
  closesAt: null,
  subject: 'broken',
  stuck: 'slow',
  createdAt: new Date('2026-11-24T04:20:00Z'),
  helper: 'Rania K',
  firstAnswerMinutes: 14,
  job: 'QA Automation Engineer',
  rating: null,
  messages: [
    { id: null, from: 'you', author: null, text: 'All ten came back.', createdAt: new Date('2026-11-24T04:20:00Z') },
    { id: 'm1', from: 'team', author: 'Rania K', text: 'Checking now.', createdAt: new Date('2026-11-24T04:34:00Z') },
  ],
};
const step = () => document.querySelector('[aria-current=step]')?.textContent;

// AIV-P5-060: R-Ticket's card on the request support asked from.
vi.mock('@/features/settings/services/supportAccess.ts', () => ({
  approveSupportAccess: vi.fn(),
  refuseSupportAccess: vi.fn(),
  endSupportAccess: vi.fn(),
}));

const primary = () => [...document.querySelectorAll('button.bg-action')].map((b) => b.textContent);

describe('My request', () => {
  it('shows a waiting access request, its button the one primary, Send secondary beside it', async () => {
    const access = {
      id: 'a',
      status: 'requested' as const,
      who: 'Pia P',
      reason: 'Looking at CR-2041',
      requestedAt: detail.createdAt,
      until: new Date('2026-11-25T04:20:00Z'),
      hours: 24,
      operatorSelf: false,
      workspace: 'Gulf Talent Partners',
    };
    const { container } = show(<RequestClient request={detail} access={access} />);
    expect(primary()).toEqual(['Approve for 24 hours']);
    await clean(container);
    cleanup();
    show(<RequestClient request={{ ...detail, status: 'fixed', waiting: false }} access={access} />);
    expect(primary()).toEqual(['Approve for 24 hours']);
    cleanup();
    show(<RequestClient request={detail} />);
    expect(primary()).toEqual(['Send']);
  });

  it('shows the step, the conversation and who is helping', async () => {
    const { container } = show(<RequestClient request={detail} />);
    expect(step()).toContain('Working on it');
    expect(screen.getByText('Checking now.')).toBeTruthy();
    expect(screen.getByText(/Rania K, Credalent support,/)).toBeTruthy();
    expect(screen.getByText('14 minutes')).toBeTruthy();
    expect(screen.queryByText('Is it solved?')).toBeNull();
    await clean(container);
  });

  // SAFETY: mutation check: sent a new reply key on each press (useRequestController) -> this test failed
  it('sends a reply once however often "Send" is pressed, and keeps it when sending fails', async () => {
    const user = userEvent.setup();
    actions.sendReply.mockRejectedValueOnce(new Error('offline'));
    show(<RequestClient request={detail} />);
    const reply = screen.getByRole('textbox', { name: 'Your reply' });
    await user.type(reply, 'Still two missing.');
    await user.click(button('Send'));
    expect((await screen.findByRole('alert')).textContent).toContain('Your text is still here');
    expect(reply).toHaveProperty('value', 'Still two missing.');
    const sent = Promise.withResolvers<void>();
    actions.sendReply.mockReturnValueOnce(sent.promise);
    await user.dblClick(button('Send'));
    expect(actions.sendReply).toHaveBeenCalledTimes(2);
    expect(actions.sendReply.mock.calls[1]?.[0].key).toBe(actions.sendReply.mock.calls[0]?.[0].key);
    sent.resolve();
    await waitFor(() => expect(reply).toHaveProperty('value', ''));
  });

  it('a fixed request asks "Is it solved?" and both answers work by keyboard', async () => {
    const user = userEvent.setup();
    const { container } = show(
      <RequestClient
        request={{ ...detail, status: 'fixed', waiting: false, closesAt: new Date('2026-12-10T06:00:00Z') }}
      />,
    );
    expect(step()).toContain('Fixed');
    expect(screen.getByText('Without an answer it closes on 10 December 2026.')).toBeDefined();
    button('Not yet').focus();
    await user.keyboard('{Enter}');
    expect(actions.answerSolved).toHaveBeenLastCalledWith({ requestId: row.id, solved: false });
    await user.click(button('Yes, thank you'));
    expect(actions.answerSolved).toHaveBeenLastCalledWith({ requestId: row.id, solved: true });
    await clean(container);
  });

  it('a closed request has no reply box and can be rated', async () => {
    const user = userEvent.setup();
    const { container } = show(<RequestClient request={{ ...detail, status: 'closed', rating: 'great' }} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close request' })).toBeNull();
    expect(button('Great').getAttribute('aria-pressed')).toBe('true');
    await user.click(button('Poor'));
    expect(actions.rateRequest).toHaveBeenCalledWith({ requestId: row.id, rating: 'poor' });
    await clean(container);
  });

  it('removes a text only after confirming, and reads "Removed"', async () => {
    const user = userEvent.setup();
    const [own, answer] = detail.messages as [RequestDetail['messages'][number], RequestDetail['messages'][number]];
    show(<RequestClient request={{ ...detail, title: null, messages: [{ ...own, text: null }, answer] }} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Removed');
    expect(screen.getAllByRole('button', { name: /^Remove text: / })).toHaveLength(1);
    await user.click(button(/^Remove text: /));
    expect(actions.removeText).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove text' }));
    expect(actions.removeText).toHaveBeenCalledWith({ requestId: row.id, messageId: 'm1' });
  });
});

// AIV-P2-189: what members read of a known problem, and following it instead of asking.
const known = {
  id: '0190d4a2-0000-7000-8000-00000000e001',
  title: 'Emails are slow',
  text: 'Emails are slow this morning. We are on it.',
  subject: 'broken' as const,
  startedAt: new Date('2026-11-24T03:40:00Z'),
  following: false,
};

describe('a known problem', () => {
  it('shows its banner with "Tell me when it is fixed", which follows once, by keyboard', async () => {
    const user = userEvent.setup();
    const { container } = show(<HelpClient firstName="Layla" {...list} problems={[known]} />);
    expect(screen.getByText(known.text)).toBeTruthy();
    button('Tell me when it is fixed').focus();
    await user.keyboard('{Enter}');
    expect(actions.followProblem).toHaveBeenCalledExactlyOnceWith({ problemId: known.id });
    await user.keyboard('{Enter}');
    expect(button('We will tell you').getAttribute('aria-disabled')).toBe('true');
    expect(actions.followProblem).toHaveBeenCalledOnce();
    await clean(container);
  });

  it('on "Ask for help" offers "Follow it" for its subject only, and sends no request', async () => {
    const user = userEvent.setup();
    const { container } = show(<NewRequestClient problems={[known]} />);
    expect(screen.getByText('We already know about this.')).toBeTruthy();
    expect(screen.getByText(/Emails are slow, since 07:40 Gulf time\./)).toBeTruthy();
    await clean(container);
    await user.click(screen.getByRole('radio', { name: 'An idea' }));
    expect(screen.queryByRole('button', { name: 'Follow it' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Something is broken' }));
    await user.click(button('Follow it'));
    expect(actions.followProblem).toHaveBeenCalledExactlyOnceWith({ problemId: known.id });
    expect(button('We will tell you')).toBeTruthy();
    expect(actions.sendRequest).not.toHaveBeenCalled();
  });

  it('says when following did not work, and offers it again', async () => {
    actions.followProblem.mockRejectedValueOnce(new Error('offline'));
    show(<HelpClient firstName="Layla" {...list} problems={[known]} />);
    await userEvent.click(button('Tell me when it is fixed'));
    expect((await screen.findByRole('alert')).textContent).toBe('That did not work. Try again.');
    expect(button('Tell me when it is fixed')).toBeTruthy();
  });
});
