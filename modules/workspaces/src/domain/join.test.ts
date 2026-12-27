import { describe, expect, it } from 'vitest';
import { companyDomain, isPublicEmailDomain, joinRequestExpiry } from './join.ts';

// AIV-P2-218: whose domain may be offered, and when a request lapses (the store compares with the injected clock:
// tests/integration/src/ask-to-join.test.ts). Synthetic addresses only.
describe('companyDomain', () => {
  // SAFETY: mutation check: dropped `!isPublicEmailDomain(domain)` from companyDomain -> every public row failed
  it.each([
    ['ap@example.com', 'example.com'],
    [' AP@Example.COM ', 'example.com'],
    // A subdomain is another domain, and a public name inside a company's is not the provider.
    ['ap@mail.example.com', 'mail.example.com'],
    ['ap@gmail.com.example.com', 'gmail.com.example.com'],
    ['ap@notgmail.com', 'notgmail.com'],
    ['"a@gmail.com"@example.com', 'example.com'],
    ['ap@gmail.com', null],
    ['ap@GMAIL.com', null],
    ['ap@outlook.com', null],
    ['ap@hotmail.co.uk', null],
    ['ap@yahoo.com.sa', null],
    ['ap@live.fr', null],
    ['ap@icloud.com', null],
    ['ap@proton.me', null],
    ['ap@eim.ae', null],
    ['ap@zoho.com', null],
    ['ap@saudi.net.sa', null],
    ['ap@passmail.net', null],
    ['ap@privaterelay.appleid.com', null],
    ['not-an-email', null],
    ['ap@', null],
    ['', null],
  ])('%s -> %s', (email, domain) => {
    expect(companyDomain(email)).toBe(domain);
  });

  it.each(['gmail.com', 'yahoo.com', 'yahoo.fr', 'gmx.de', 'aol.com', 'qq.com', 'mailinator.com'])(
    '%s is a public provider',
    (domain) => expect(isPublicEmailDomain(domain)).toBe(true),
  );
});

describe('joinRequestExpiry', () => {
  it('is 30 days after the clock it is given', () => {
    expect(joinRequestExpiry(new Date('2026-12-27T10:00:00Z'))).toEqual(new Date('2027-01-26T10:00:00Z'));
  });
});
