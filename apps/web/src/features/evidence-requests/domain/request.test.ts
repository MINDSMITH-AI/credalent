import { getTranslations } from '@credalent/i18n';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  composeMessage,
  requestItems,
  sendsTemplateUnedited,
  templateAsk,
  type DraftPreview,
  type MessageText,
} from './request.ts';

// AIV-P1-038: the message around the model's phrases, or the template. Synthetic cast only.
let text: MessageText;
beforeAll(async () => {
  const t = await getTranslations('en', 'Asia/Dubai');
  text = (key, values) => t(`evidenceRequests.message.${key}`, values);
});
const list = (items: string[], type: 'conjunction' | 'disjunction') =>
  new Intl.ListFormat('en', { type }).format(items);
const sara = { name: 'Sara Al Qahtani', jobTitle: 'Senior AI Engineer' };
const claims = ['States they built a Gulf Arabic evaluation set.', 'Cut the cost per request by 40%.'];
const draft = (over: Partial<DraftPreview> = {}): DraftPreview => ({
  requestId: 'r1',
  confirmLogin: false,
  saved: null,
  claims,
  asks: [],
  links: [],
  drafted: {
    phrases: ['the Gulf Arabic evaluation set you described', 'the cost-per-request reduction'],
    examples: ['a dashboard export', 'a document', 'a short write-up'],
  },
  listedProfile: false,
  ...over,
});

describe('Feature: Drafted evidence request shown as a preview', () => {
  it("Scenario: Sara's preview: her first name, the role, her two claims in order, and the confidentiality line", () => {
    expect(composeMessage(text, list, sara, draft())).toBe(
      [
        'Hi Sara,',
        'To complete your assessment for Senior AI Engineer, could you share anything that shows the following?\n(1) the Gulf Arabic evaluation set you described\n(2) the cost-per-request reduction\nFor example a dashboard export, a document, or a short write-up.',
        'A link or file is fine. Please do not send code or documents your employer owns or that are confidential.',
      ].join('\n\n'),
    );
  });

  it('Scenario: Model unavailable: the template lists the open claims as they were recorded', () => {
    const message = composeMessage(text, list, sara, draft({ drafted: null }));
    expect(message).toContain('could you share anything that shows the work behind these points?');
    expect(message).toContain(
      '(1) “States they built a Gulf Arabic evaluation set.”\n(2) “Cut the cost per request by 40%.”',
    );
    expect(message).toContain('Please do not send code or documents your employer owns or that are confidential.');
  });

  // AIV-P1-210: the listed profile is its own item with its own upload slot, so the message carries no separate sentence.
  it('Scenario: The listed profile sits next to claim items: the message no longer carries the separate sentence', () => {
    for (const drafted of [draft().drafted, null])
      expect(composeMessage(text, list, sara, draft({ listedProfile: true, drafted }))).not.toContain(
        'Your CV lists a GitHub profile we could not open.',
      );
  });

  it('Scenario: The listed profile alone: the template asks for a public repository and quotes nothing', () => {
    const only = draft({ listedProfile: true, claims: [], drafted: null });
    expect(composeMessage(text, list, sara, only)).toBe(
      [
        'Hi Sara,',
        'Your CV lists a GitHub profile we could not open. To complete your assessment for Senior AI Engineer, could you share a link to a public repository of your own work?',
        'A link or file is fine. Please do not send code or documents your employer owns or that are confidential.',
      ].join('\n\n'),
    );
    // Nothing recorded is quoted, so there is no template ask to rewrite before sending.
    expect(templateAsk(text, sara.jobTitle, [])).toBeNull();
  });

  it("a person's saved edit is shown as it is; an unnamed applicant is greeted without a name", () => {
    expect(composeMessage(text, list, sara, draft({ saved: 'Hi Sara, a short note.' }))).toBe('Hi Sara, a short note.');
    expect(composeMessage(text, list, { ...sara, name: null }, draft())).toMatch(/^Hello,\n\n/);
  });
});

describe('Feature: Ask a candidate with nothing on file for evidence (AIV-P1-466)', () => {
  const asks = [{ name: 'Own product outcomes', expected: 'Metrics the candidate owned.' }];
  it('asks plainly for work per competency, after the claims, never quoting the rubric line as her words', () => {
    const only = composeMessage(text, list, sara, draft({ claims: [], drafted: null, asks }));
    expect(only).toBe(
      'Hi Sara,\n\nTo complete your assessment for Senior AI Engineer, could you share work that shows this competency?\n(1) Own product outcomes: Metrics the candidate owned.\n\nA link or file is fine. Please do not send code or documents your employer owns or that are confidential.',
    );
    // Asks alone hold no quoted claim: the message may be sent as it stands.
    expect(sendsTemplateUnedited(only, templateAsk(text, sara.jobTitle, []))).toBe(false);
    expect(composeMessage(text, list, sara, draft({ asks }))).toContain(
      'We would also like to see work that shows this competency:\n(1) Own product outcomes: Metrics the candidate owned.',
    );
  });
});

describe('Feature: Request evidence offers an unreadable CV link as an item (AIV-P1-500)', () => {
  const address = 'https://portfolio.credalent.example/tarek/platform-migration';
  const links = [address];

  it('names the item in the message and carries no link address', () => {
    const message = composeMessage(text, list, sara, draft({ claims: [], drafted: null, links }));
    expect(message).toContain('a link in your CV we could not open');
    expect(message).toContain('Could you send the work behind it, or a link we can open?');
    // SAFETY: the address is personal data: the message is built from the count of links, never from them.
    expect(message).not.toContain('credalent.example');
    // Its own words, never a quoted claim: the message may be sent as it stands, and no repository is asked for.
    expect(sendsTemplateUnedited(message, templateAsk(text, sara.jobTitle, []))).toBe(false);
    expect(message).not.toContain('public repository');
  });

  it('follows the claims and says "Also"; several links are counted, never listed', () => {
    expect(composeMessage(text, list, sara, draft({ links }))).toContain(
      'Also, there is a link in your CV we could not open.',
    );
    expect(composeMessage(text, list, sara, draft({ links: [address, `${address}-2`] }))).toContain(
      'Also, there are 2 links in your CV we could not open. Could you send the work behind them, or links we can open?',
    );
  });

  it('is a link item, not a claim or an ask', () => {
    const items = [
      { competencyId: 's-cv', itemId: null, claim: address, sourceId: 's-cv' },
      { competencyId: 'c1', itemId: null, claim: 'Work.' },
    ];
    expect(requestItems(items, [])).toEqual({
      claims: [],
      asks: [{ name: null, expected: 'Work.' }],
      links,
    });
  });
});

describe('Feature: Send evidence requests after the preview (AIV-P1-039)', () => {
  it('the template, as composed or with only its greeting changed, is the unedited template; a rewrite is not', () => {
    const ask = templateAsk(text, sara.jobTitle, claims);
    const template = composeMessage(text, list, sara, draft({ drafted: null }));
    expect(sendsTemplateUnedited(template, ask)).toBe(true);
    expect(sendsTemplateUnedited(template.replace('Hi Sara,', 'Dear Sara,'), ask)).toBe(true);
    expect(sendsTemplateUnedited(template.replace('“Cut the cost per request by 40%.”', 'the cost work'), ask)).toBe(
      false,
    );
    // A model draft carries no template ask.
    expect(sendsTemplateUnedited(composeMessage(text, list, sara, draft()), null)).toBe(false);
  });
});

describe('Prove your GitHub account (AIV-P1-187)', () => {
  const ask =
    'On the upload page, please sign in with GitHub to prove your account and help us match your commits to you.';

  it('the message gains one line asking for it, before the close', () => {
    const message = composeMessage(text, list, sara, draft({ confirmLogin: true }));
    expect(message.split('\n\n').at(-2)).toBe(ask);
  });

  it('alone, the message asks only for sign-in, never for a repository', () => {
    const only = composeMessage(text, list, sara, draft({ confirmLogin: true, claims: [], drafted: null }));
    expect(only).toBe(['Hi Sara,', ask].join('\n\n'));
  });
});

describe('sendsTemplateUnedited (AIV-P1-689)', () => {
  // SAFETY: mutation check: compared the whole ask block with `includes` -> this test failed (raw recorded sent)
  it('knows the unedited template whatever order the claims are in', () => {
    const recorded = ['Cut cost by 40%.', 'Built the evaluation set.'];
    const message = `Hi,\n\n${templateAsk(text, 'Senior AI Engineer', recorded)}\n\nThanks.`;
    expect(sendsTemplateUnedited(message, templateAsk(text, 'Senior AI Engineer', recorded.toReversed()))).toBe(true);
    const edited = message.replace('Cut cost by 40%.', 'the cost work');
    expect(sendsTemplateUnedited(edited, templateAsk(text, 'Senior AI Engineer', recorded))).toBe(false);
  });
});
