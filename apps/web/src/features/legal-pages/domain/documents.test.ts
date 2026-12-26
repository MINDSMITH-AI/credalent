import { describe, expect, it } from 'vitest';
import { intlConfig } from '@credalent/i18n';
import { policyLinks } from '../../marketing-home/domain/links.ts';
import { connectorItems, isLegalDoc, legalDocs } from './documents.ts';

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

describe('the connector section of the privacy notice (AIV-P1-241, ADR-021)', () => {
  it('lists what is shared and what never is, who turns it on, that data leaves the UAE, and the sub-processors', async () => {
    const { legal } = (await intlConfig('en', 'Asia/Dubai')).messages as unknown as {
      legal: { privacy: { connector: Record<'title' | 'body' | (typeof connectorItems)[number], string> } };
    };
    const { connector } = legal.privacy;
    expect(connector.title).toBe('When a recruiter uses ChatGPT or Claude');
    expect(connector.body).toContain('until the workspace admin turns it on');
    expect(connector.body).toContain('outside the UAE');
    expect(connector.shared).toMatch(/^What is shared: .*name.*scores/);
    expect(connector.never).toMatch(/^What is never shared: email, phone, address.*CV text/);
    expect(connector.processors).toMatch(/OpenAI.*Anthropic/);
    expect(connector.deletion).toContain('ask for your data to be deleted');
    for (const item of connectorItems) expect(connector[item], item).toEqual(expect.any(String));
  });
});
