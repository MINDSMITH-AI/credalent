import { describe, expect, it } from 'vitest';
import {
  IdentityError,
  maskEmail,
  methodSubject,
  normalizeEmail,
  personLabel,
  trustedEmail,
  type IdTokenIdentity,
} from './user.ts';

const OURS = 'https://tenant.ciamlogin.credalent.example/v2.0';
const OTHER = 'https://other-idp.credalent.example';
const GOOGLE = 'https://accounts.google.com';
const ISSUERS = { tenant: OURS, google: GOOGLE };

const token = (overrides: Partial<IdTokenIdentity>): IdTokenIdentity => ({
  issuer: OURS,
  subject: 's',
  email: 'alex@example.com',
  emailVerified: true,
  displayName: null,
  ...overrides,
});

describe('identity domain', () => {
  it('normalises an email to its trimmed lower-case form', () => {
    expect(normalizeEmail('  Nadia@Example.COM ')).toBe('nadia@example.com');
  });

  it('a refusal says what to do and nothing else', () => {
    expect(new IdentityError('unverified_email').message).toBe('Verify your email to continue.');
    expect(new IdentityError('email_not_confirmed').message).toBe(
      'We could not confirm this email. Use the sign-in you used before.',
    );
  });

  // SAFETY: mutation check: accepted an absent claim from any issuer -> the "other issuer, absent" row failed
  // SAFETY: mutation check: treated false like absent for our issuer -> the "local, false" row failed
  // SAFETY: mutation check: hd check removed from trustedEmail -> the "google, company domain, no hd" row failed
  // SAFETY: mutation check: trusted a missing claim for a federated (idp) token -> the "sso, absent" row failed
  it.each<[string, Partial<IdTokenIdentity>, boolean]>([
    ['local, true', { emailVerified: true }, true],
    ['local, absent', { emailVerified: undefined }, true],
    ['local, false', { emailVerified: false }, false],
    ['local, idp is the tenant itself, absent', { idp: OURS, emailVerified: undefined }, true],
    ['sso, true', { idp: 'okta.credalent.example', emailVerified: true }, true],
    ['sso, absent', { idp: 'okta.credalent.example', emailVerified: undefined }, false],
    ['sso, false', { idp: 'okta.credalent.example', emailVerified: false }, false],
    ['other issuer, true', { issuer: OTHER }, true],
    ['other issuer, absent', { issuer: OTHER, emailVerified: undefined }, false],
    ['google, gmail.com', { issuer: GOOGLE, email: 'dev@gmail.com' }, true],
    ['google, gmail.com, false', { issuer: GOOGLE, email: 'dev@gmail.com', emailVerified: false }, false],
    ['google, company domain, no hd', { issuer: GOOGLE, email: 'rhea@agency.example.com' }, false],
    [
      'google, hd equal to the domain',
      { issuer: GOOGLE, email: 'pia@agency.example.com', hostedDomain: 'Agency.example.com' },
      true,
    ],
    [
      'google, hd of another domain',
      { issuer: GOOGLE, email: 'pia@agency.example.com', hostedDomain: 'other.example.com' },
      false,
    ],
    [
      'google, hd but absent claim',
      { issuer: GOOGLE, email: 'pia@agency.example.com', hostedDomain: 'agency.example.com', emailVerified: undefined },
      false,
    ],
  ])('trustedEmail: %s is %s', (_name, overrides, trusted) => {
    expect(trustedEmail(token(overrides), ISSUERS)).toBe(trusted);
  });

  // SAFETY: mutation check: keyed the method on sub instead of oid -> the "same oid" row failed
  it('keys a tenant method on oid, and any other method on sub', () => {
    expect(methodSubject(token({ subject: 'recruiter-app', objectId: 'oid-1' }), ISSUERS)).toBe('oid-1');
    expect(methodSubject(token({ subject: 'candidate-app', objectId: 'oid-1' }), ISSUERS)).toBe('oid-1');
    expect(methodSubject(token({ subject: 'no-oid' }), ISSUERS)).toBe('no-oid');
    expect(methodSubject(token({ issuer: GOOGLE, subject: 'g-1', objectId: 'oid-1' }), ISSUERS)).toBe('g-1');
  });

  // SAFETY: mutation check: returned the email's local part instead of the masked email -> the "masked email" row failed
  it('names a person by display name, then a masked email, never the login handle', () => {
    expect(personLabel({ displayName: 'Hana Owner', email: 'hana.owner@example.com' })).toBe('Hana Owner');
    expect(personLabel({ displayName: '  ', email: 'hana.owner@example.com' })).toBe('h***@example.com');
    expect(personLabel({ displayName: null, email: 'hana.owner@example.com' })).toBe('h***@example.com');
    expect(personLabel({ displayName: null, email: 'hana.owner@example.com' })).not.toContain('hana.owner');
    expect(maskEmail('not-an-email')).toBe('***');
  });
});
