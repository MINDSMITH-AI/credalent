import { describe, expect, it } from 'vitest';
import { listingModeratedData, type Sender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P5-026 (#530): the owner's email after an operator's moderation decision. Synthetic: Pia Platform decides on
// Sample Logistics LLC's "Warehouse Supervisor".

const pia: Sender = {
  name: 'Pia Platform',
  shortName: 'Pia',
  email: 'pia.platform@example.com',
  workspace: 'Sample Logistics LLC',
};
const ctx = { locale: 'en' as const, timeZone: 'Asia/Dubai', origin: 'https://credalent.example', synthetic: false };
const decided = {
  jobTitle: 'Warehouse Supervisor',
  message: 'Please take out the photo request and the age limit.',
  reason: 'Neither is evidence of ability to do the job.',
};

describe('listing-moderated template', () => {
  it('Scenario: Ask for a fix: the owner is emailed the message and reason, and told the listing stays published', async () => {
    const { subject, text } = await renderEmail(
      'listing-moderated',
      { decision: 'fix_asked', ...decided },
      { ...ctx, sender: pia },
    );
    expect(subject).toBe('A Credalent operator asked for a change to your job listing');
    expect(text).toContain(
      [
        'Sent by Pia Platform, Credalent',
        '',
        'PLEASE CHANGE WAREHOUSE SUPERVISOR',
        '',
        'Pia Platform at Credalent reviewed your job listing and asks you to change it. It stays published.',
        '',
        'Message',
        '“Please take out the photo request and the age limit.”',
        '',
        'Reason',
        '“Neither is evidence of ability to do the job.”',
        '',
        'Questions, or think this is wrong? Reply to this email and it goes to Pia.',
      ].join('\n'),
    );
    expect(text).toContain('You are receiving this because you created this job on Credalent.');
  });

  it('Scenario: Remove: the owner is told it was unpublished and nothing was deleted', async () => {
    const { subject, text } = await renderEmail(
      'listing-moderated',
      { decision: 'removed', ...decided },
      { ...ctx, sender: pia },
    );
    expect(subject).toBe('Your job listing was taken off the candidate site');
    expect(text).toContain('Nothing was deleted: its applications and candidates stay as they are.');
  });

  it('refuses a blank reason or message, as the console does', () => {
    expect(listingModeratedData.safeParse({ decision: 'removed', ...decided, reason: ' ' }).success).toBe(false);
    expect(listingModeratedData.safeParse({ decision: 'removed', ...decided, message: '' }).success).toBe(false);
  });

  it('Scenario: No personal data in email subjects: neither names the job, operator or workspace', async () => {
    for (const decision of ['fix_asked', 'removed'] as const) {
      const { subject } = await renderEmail('listing-moderated', { decision, ...decided }, { ...ctx, sender: pia });
      expect(subject).not.toMatch(/Warehouse|Pia|Platform|Sample|Logistics|example\.com/);
    }
  });
});
