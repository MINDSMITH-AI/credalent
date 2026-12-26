import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { countSignUp, countVisit } from './visits.ts';

const records = vi.hoisted(() => ({ count: vi.fn(), setCompanySource: vi.fn() }));
const log = vi.hoisted(() => ({ warn: vi.fn() }));
const sent = vi.hoisted(() => ({ headers: new Headers() }));
const mode = vi.hoisted(() => ({ pilot: false }));
vi.mock('./business', () => ({ getBusinessRecords: () => records }));
vi.mock('./flags', () => ({ pilotMode: () => mode.pilot }));
vi.mock('@credalent/observability', () => ({ log }));
vi.mock('next/headers', () => ({ headers: async () => sent.headers }));

let caller = 0;
const request = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  new NextRequest(`https://app.credalent.example${path}`, {
    method,
    headers: {
      host: 'app.credalent.example',
      'sec-fetch-dest': 'document',
      'user-agent': 'Mozilla/5.0 Safari/605.1',
      'x-forwarded-for': `10.0.0.${(caller += 1)}`,
      ...headers,
    },
  });

const fromOneAddress = () => countVisit(request('/', { 'x-forwarded-for': '10.9.9.9' }));

beforeEach(() => {
  vi.clearAllMocks();
  mode.pilot = false;
});

describe('counting a visit', () => {
  it('counts a page a person opens as an audience and a source word, and nothing else', async () => {
    await countVisit(request('/?email=sara@example.com', { referer: 'https://www.linkedin.com/in/someone' }));
    expect(records.count).toHaveBeenCalledExactlyOnceWith('visits', { audience: 'company', source: 'linkedin' });
  });

  it.each([
    ['a router prefetch', request('/jobs', { 'sec-fetch-dest': 'empty' })],
    ['a prerender', request('/jobs', { 'sec-purpose': 'prefetch;prerender' })],
    ['a bot', request('/', { 'user-agent': 'Googlebot/2.1' })],
    ['a form post', request('/', {}, 'POST')],
    ['a signed-in page', request('/app/jobs')],
    ['the next page of the same visit', request('/terms', { referer: 'https://app.credalent.example/' })],
  ])('does not count %s', (_, asked) => {
    expect(countVisit(asked)).toBeNull();
    expect(records.count).not.toHaveBeenCalled();
  });

  it('does not count the candidate site while the pilot closes it', () => {
    mode.pilot = true;
    expect(countVisit(request('/jobs'))).toBeNull();
  });

  // SAFETY: mutation check: removed the rate limit -> this test failed
  it('stops counting one address after 10 a minute', () => {
    for (let i = 0; i < 10; i += 1) expect(fromOneAddress()).not.toBeNull();
    expect(fromOneAddress()).toBeNull();
  });

  it('never fails the page when the count cannot be saved, and logs the error type only', async () => {
    records.count.mockRejectedValueOnce(new Error('secret detail'));
    await expect(countVisit(request('/'))).resolves.toBeUndefined();
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain('secret');
  });
});

describe('counting a sign-up', () => {
  it('keeps a company source only when the request carries one', async () => {
    sent.headers = new Headers({ host: 'app.credalent.example', referer: 'https://app.credalent.example/app' });
    await countSignUp('company', 'w1');
    expect(records.count).toHaveBeenCalledWith('signUps', { audience: 'company', source: 'other' });
    expect(records.setCompanySource).not.toHaveBeenCalled();
    sent.headers = new Headers({
      host: 'app.credalent.example',
      referer: 'https://app.credalent.example/app?utm_source=partner',
    });
    await countSignUp('company', 'w1');
    expect(records.setCompanySource).toHaveBeenCalledExactlyOnceWith('w1', 'partner');
  });

  it('never fails the sign-up', async () => {
    records.count.mockRejectedValueOnce(new Error('down'));
    await expect(countSignUp('candidate')).resolves.toBeUndefined();
  });
});
