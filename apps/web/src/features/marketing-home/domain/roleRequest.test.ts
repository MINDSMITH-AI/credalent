import { describe, expect, it } from 'vitest';
import { parseRoleRequest, ROLE_REQUEST_NOTE_MAX } from './roleRequest.ts';

// AIV-P5-014: the role family request's schema. Synthetic visitor (personas.md).
const valid = { name: ' Nadia Rahman ', email: ' Nadia.Rahman@Example.com ', role: 'Actuarial analyst', note: '' };

describe('Feature: Request a new role family from the website (schema)', () => {
  it('accepts a valid request, trimmed, the address lower-cased and an empty note as none', () => {
    expect(parseRoleRequest(valid)).toEqual({
      ok: true,
      request: { name: 'Nadia Rahman', email: 'nadia.rahman@example.com', role: 'Actuarial analyst', note: null },
    });
  });

  it('Scenario: Validation: without a work email, the email field is at fault', () => {
    expect(parseRoleRequest({ ...valid, email: '' })).toEqual({ ok: false, fields: ['email'] });
    expect(parseRoleRequest({ ...valid, email: 'nadia.rahman' })).toEqual({ ok: false, fields: ['email'] });
    expect(parseRoleRequest({ name: 'Nadia Rahman', role: 'Actuarial analyst' })).toEqual({
      ok: false,
      fields: ['email'],
    });
  });

  it('refuses an over-long note, and a blank name or role', () => {
    expect(parseRoleRequest({ ...valid, note: 'x'.repeat(ROLE_REQUEST_NOTE_MAX + 1) })).toEqual({
      ok: false,
      fields: ['note'],
    });
    expect(parseRoleRequest({ ...valid, note: 'x'.repeat(ROLE_REQUEST_NOTE_MAX) }).ok).toBe(true);
    expect(parseRoleRequest({ ...valid, name: '  ', role: '' })).toEqual({ ok: false, fields: ['name', 'role'] });
  });

  it('keeps the honeypot, so the server can drop a bot', () => {
    const parsed = parseRoleRequest({ ...valid, website: 'https://spam.credalent.example' });
    expect(parsed.ok && parsed.request.website).toBe('https://spam.credalent.example');
  });
});
