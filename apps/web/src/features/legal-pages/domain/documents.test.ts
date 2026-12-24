import { describe, expect, it } from 'vitest';
import { intlConfig } from '@credalent/i18n';
import { policyLinks } from '../../marketing-home/domain/links.ts';
import { isLegalDoc, legalDocs } from './documents.ts';

describe('legalDocs', () => {
  it('has a title and body in the messages for every section of every notice', async () => {
    const { legal } = (await intlConfig('en', 'Asia/Dubai')).messages as unknown as {
      legal: Record<string, Record<string, unknown>>;
    };
    for (const [doc, sections] of Object.entries(legalDocs)) {
      const messages = legal[doc];
      for (const section of sections)
        expect(messages?.[section], `${doc}.${section}`).toMatchObject({
          title: expect.any(String),
          body: expect.any(String),
        });
    }
  });

  it('has a notice for every footer policy link, and the contact page a no-inbox text', async () => {
    const { legal } = (await intlConfig('en', 'Asia/Dubai')).messages as unknown as {
      legal: { contact: { general: unknown } };
    };
    expect(policyLinks.map((l) => l.key).toSorted()).toEqual(Object.keys(legalDocs).toSorted());
    expect(legal.contact.general).toMatchObject({ bodyNoInbox: expect.any(String) });
  });

  it('accepts only the three notices as a path segment', () => {
    expect(['privacy', 'terms', 'contact'].every(isLegalDoc)).toBe(true);
    expect(['', 'constructor', 'toString', 'admin'].some(isLegalDoc)).toBe(false);
  });
});

describe('the privacy notice (AIV-P1-492)', () => {
  it('says where data stays, that a person decides, and how to ask for deletion', async () => {
    const { legal } = (await intlConfig('en', 'Asia/Dubai')).messages as unknown as {
      legal: { privacy: Record<'where' | 'ai' | 'rights', { body: string }> };
    };
    expect(legal.privacy.where.body).toContain('database and files are in Microsoft Azure UAE North, in the UAE');
    expect(legal.privacy.ai.body).toContain('A person makes every decision.');
    expect(legal.privacy.rights.body).toContain('copy of your data or for it to be deleted');
  });
});
