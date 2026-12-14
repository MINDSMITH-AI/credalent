import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import { repeatsClaim, requestEvidenceOutput, requestEvidenceResult } from './evidenceRequest';

// AIV-P1-318: the request in Credalent's words, never the candidate's (ADR-021 point 1).
const MARK = 'orchid lantern ledger';
const CLAIM = `States they built a Gulf Arabic evaluation set. Nothing to inspect yet. ${MARK}`;
const link = 'https://app.credalent.example/app/candidates/c?job=j';
const citation = { kind: 'CV', label: 'cv-1.pdf', date: '2026-11-10', link: `${link}#evidence-i1` };
const shown = {
  candidate: 'Sara Al Qahtani',
  title: 'Senior AI Engineer',
  groups: [{ competencies: ['Evaluation design'], citation }],
  links: 0,
  listedProfile: false,
  confirmLogin: false,
  message: 'Hi Sara',
  policy: { afterDays: 2, maxCount: 2 },
  link,
};

describe('requestEvidenceResult', async () => {
  const t = await getTranslations(defaultLocale, defaultTimeZone);

  it('names an item by competency, kind and citation, and holds no claim wording', () => {
    // SAFETY: mutation check: `...shown.claims` put back into the items -> this test failed
    const result = requestEvidenceResult(t, { ...shown, claims: [CLAIM] } as typeof shown);
    expect(JSON.stringify(requestEvidenceOutput.parse(result))).not.toContain(MARK);
    expect(result.items).toEqual([
      { competencies: ['Evaluation design'], text: 'CV claim · nothing to inspect · counts zero', citation },
    ]);
    expect(result.summary).toContain(
      `1. Evaluation design · CV claim · nothing to inspect · counts zero · CV · cv-1.pdf · 2026-11-10 · ${citation.link}`,
    );
  });

  it('names a claim whose source is not found as a claim, with no kind it cannot show', () => {
    const { items } = requestEvidenceResult(t, {
      ...shown,
      groups: [{ competencies: ['Evaluation design'], citation: null }],
    });
    expect(items).toEqual([
      { competencies: ['Evaluation design'], text: 'Claim · nothing to inspect · counts zero', citation: null },
    ]);
  });

  it('names a link item in Credalent’s words, with no address', () => {
    const { items } = requestEvidenceResult(t, { ...shown, groups: [], links: 1 });
    expect(items).toEqual([
      { competencies: [], text: 'The work behind a link in the CV that could not be opened', citation: null },
    ]);
  });

  it('keeps Credalent’s own text for the listed profile and login, with no citation', () => {
    const { items } = requestEvidenceResult(t, { ...shown, groups: [], listedProfile: true, confirmLogin: true });
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.citation === null && i.competencies.length === 0)).toBe(true);
  });
});

// SAFETY: mutation check: repeatsClaim made to return false -> 'passes a 4-word run, catches a 5-word run…' failed
describe('repeatsClaim', () => {
  it('passes a 4-word run, catches a 5-word run, ignores case and punctuation, passes no claims', () => {
    expect(repeatsClaim('the Gulf Arabic evaluation set you described', [CLAIM])).toBe(false);
    expect(repeatsClaim('they built a Gulf Arabic evaluation', [CLAIM])).toBe(true);
    expect(repeatsClaim('BUILT a Gulf-Arabic evaluation set!', [CLAIM])).toBe(true);
    expect(repeatsClaim('anything at all here', [])).toBe(false);
    expect(repeatsClaim('built a Gulf', ['built a Gulf'])).toBe(false);
  });
});
