import { describe, expect, it } from 'vitest';
import { memberInvitationData, type MemberInvitationData, type Sender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P1-003: the invitation template against the EInvite and ERoles artboards (docs/01-design/artboards). Synthetic cast.

const sender: Sender = {
  name: 'Layla Haddad',
  shortName: 'Layla',
  email: 'layla.haddad@example.com',
  workspace: 'Gulf Talent Partners',
};
const data: MemberInvitationData = {
  role: 'hiring_owner',
  scope: 'Senior AI Engineer',
  // 27 Nov 2026 in Dubai.
  expiresAt: new Date('2026-11-27T08:00:00Z'),
  link: 'https://credalent.example/l/9fK2xQ7mT4vB',
};
const ctx = {
  locale: 'en' as const,
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender,
};

describe('member-invitation template', () => {
  it('renders the EInvite plain-text version, with no delete-data link (a member, not a candidate)', async () => {
    const { subject, text } = await renderEmail('member-invitation', data, ctx);
    expect(subject).toBe('You are invited to Gulf Talent Partners on Credalent');
    expect(text).toBe(
      [
        'Sent by Layla Haddad at Gulf Talent Partners through Credalent',
        '',
        'LAYLA HADDAD INVITED YOU TO GULF TALENT PARTNERS',
        '',
        'Layla Haddad invited you to Gulf Talent Partners as Hiring owner for Senior AI Engineer. Accept the invitation to get started.',
        '',
        'You can: approve the scoring guide for Senior AI Engineer and review its shortlist.',
        '',
        'You cannot: see other jobs or their candidates. Hiring owners see only the jobs they are given.',
        '',
        'Note: *Accept the invitation before it expires on 27 November 2026.*',
        '',
        'Accept invitation:',
        'https://credalent.example/l/9fK2xQ7mT4vB',
        '',
        '--',
        'Gulf Talent Partners',
        'You are receiving this because a member of this workspace invited you.',
        'Replies go to Layla Haddad.',
        'Privacy: https://credalent.example/privacy',
        '',
        'Powered by Credalent',
      ].join('\n'),
    );
  });

  // AIV-P1-778 (F37): decision.record refuses a hiring owner (addPeople.test.ts holds that against the permission table).
  it('never tells a hiring owner they can record the hiring decision', async () => {
    const { html, text } = await renderEmail('member-invitation', data, ctx);
    for (const body of [html, text]) expect(body).not.toMatch(/record the hiring decision/i);
  });

  it('renders the HTML: preheader, the role in bold, one button with its copy link, no delete-data link', async () => {
    const { html } = await renderEmail('member-invitation', data, ctx);
    expect(html).toContain('Accept to see what this role covers. The invitation expires on 27 November 2026.');
    expect(html).toContain('as <strong>Hiring owner</strong> for Senior AI Engineer.');
    expect(html).toContain('<strong>You can:</strong>');
    expect(html.match(/class="e-button"/g)).toHaveLength(1);
    expect(html.match(/href="https:\/\/credalent.example\/l\/9fK2xQ7mT4vB"/g)).toHaveLength(1);
    expect(html).not.toContain('Ask us to delete your data');
  });

  it.each([
    ['admin', 'as Workspace admin. Accept', 'You can: manage members and workspace settings'],
    [
      'recruiter',
      'as Recruiter. Accept',
      'You cannot: invite members, change workspace settings or a job’s hiring owner.',
    ],
    ['interviewer', 'as Interviewer for Senior AI Engineer. Accept', 'You can: see the candidates you interview for'],
  ] as const)('the %s variant (ERoles)', async (role, intro, scopeLine) => {
    const scope = role === 'interviewer' ? 'Senior AI Engineer' : null;
    const { subject, text } = await renderEmail('member-invitation', { ...data, role, scope }, ctx);
    expect(subject).toBe('You are invited to Gulf Talent Partners on Credalent');
    expect(text).toContain(intro);
    expect(text).toContain(scopeLine);
  });

  // AIV-P2-209: "A few words, if you like".
  it("quotes the inviter's words under the intro as plain text, escaped, and never in the subject", async () => {
    const words = 'Welcome! Start with the <b>QA</b> job: https://example.com/start';
    const { subject, html, text } = await renderEmail('member-invitation', { ...data, words }, ctx);
    expect(subject).toBe('You are invited to Gulf Talent Partners on Credalent');
    expect(text).toContain(
      ['Accept the invitation to get started.', '', 'From Layla Haddad', `“${words}”`, '', 'You can:'].join('\n'),
    );
    expect(html).toContain('From Layla Haddad');
    expect(html).toContain('Start with the &lt;b&gt;QA&lt;/b&gt; job');
    // The words make no link: the one link is the accept button's, with its copy line.
    expect(html).not.toContain('href="https://example.com/start"');
    expect(memberInvitationData.safeParse({ ...data, words: 'x'.repeat(501) }).success).toBe(false);
  });

  it('says nothing more when the inviter wrote no words', async () => {
    const { text } = await renderEmail('member-invitation', data, ctx);
    expect(text).not.toContain('From Layla Haddad');
  });

  // AIV-P1-786 (F70): a sender with no name of their own goes by the workspace's.
  it('never says "X invited you to X"', async () => {
    const { html, text } = await renderEmail('member-invitation', data, {
      ...ctx,
      sender: { ...sender, name: sender.workspace },
    });
    expect(text).toContain('YOU ARE INVITED TO GULF TALENT PARTNERS');
    expect(`${html}${text}`).not.toMatch(/Gulf Talent Partners invited you to Gulf Talent Partners/i);
  });

  it('refuses a link that is not a URL, and an unknown role', () => {
    expect(memberInvitationData.safeParse({ ...data, link: 'javascript:alert(1)' }).success).toBe(false);
    expect(memberInvitationData.safeParse({ ...data, role: 'owner' }).success).toBe(false);
  });
});
