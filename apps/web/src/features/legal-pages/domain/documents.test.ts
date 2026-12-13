import { describe, expect, it } from 'vitest';
import en from '../../../../../../packages/i18n/messages/en.json' with { type: 'json' };
import { policyLinks } from '../../marketing-home/domain/links.ts';
import { isLegalDoc, legalDocs } from './documents.ts';

describe('legalDocs', () => {
  it('has a title and body in the messages for every section of every notice', () => {
    for (const [doc, sections] of Object.entries(legalDocs)) {
      const messages = (en.legal as unknown as Record<string, Record<string, { title?: string; body?: string }>>)[doc];
      for (const section of sections)
        expect(messages?.[section], `${doc}.${section}`).toMatchObject({
          title: expect.any(String),
          body: expect.any(String),
        });
    }
  });

  it('has a notice for every footer policy link, and the contact page a no-inbox text', () => {
    expect(policyLinks.map((l) => l.key).toSorted()).toEqual(Object.keys(legalDocs).toSorted());
    expect(en.legal.contact.general.bodyNoInbox).toEqual(expect.any(String));
  });

  it('accepts only the three notices as a path segment', () => {
    expect(['privacy', 'terms', 'contact'].every(isLegalDoc)).toBe(true);
    expect(['', 'constructor', 'toString', 'admin'].some(isLegalDoc)).toBe(false);
  });
});
