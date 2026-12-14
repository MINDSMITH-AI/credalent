'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, IconButton, ProvenanceTag } from '@credalent/ui';
import { MailQuestion } from 'lucide-react';
import type { ProfileData } from '../domain/profile.ts';
import { icon } from './icon.tsx';

// AIV-P1-179: a GitHub profile the CV lists that Credalent could not read, as a claim on the candidate evidence profile.
// Deviation: the Candidate artboard (docs/01-design/artboards/Candidate.dc.html) draws no such row; it reuses the
// evidence cards' layout, the shared ProvenanceTag ("Claim only", as the ticket asks) and the "Limit:" line, under
// "Competency by competency", since a listed profile backs no competency. No highlighter: nothing here is cited.
// Deviation: the ticket's "GitHub profile listed; not readable yet" takes a comma, not a semicolon: the catalogue uses
// none (packages/i18n/test/copy.test.ts).
// AIV-P1-256 (owner, 4 Dec 2026): a profile not read yet (`pending`) is drawn in the same card, titled "GitHub profile
// listed, not read yet", so a read that never ran is not silent. It has no "Request evidence" button: the read is
// still due, and a request asks only for a profile that could not be read.
// AIV-P1-470: a work link the CV lists that could not be read is drawn like a listed profile, "Link listed, could not
// be read: {reason}", a claim counting zero with its "Request evidence"; the links past the cap of 5 are one line.
// AIV-P1-500: its "Request evidence" asks for the work behind that link (its own request item); a link the candidate
// sent as an answer and the reader refused is listed the same way, without the button.
// AIV-P1-469: a link a member added is drawn in the same card, "Linked by you on 12 Dec · Reading…", until its read
// is done. Adding it says where the work is, never who wrote it: what it backs shows on the evidence cards with its
// own authorship limit.
// AIV-P1-259: when Credalent's GitHub reader app is unavailable, a pending profile and each pending repository say so
// in the same card (icon and words), and state that it says nothing about the candidate's work. No new layout.

export function ListedProfiles({
  claims,
  unavailableRepositories,
  addedLinks = [],
  cvLinks = [],
  cvLinksNotRead = 0,
  onRequestEvidence,
  onRequestLink = null,
}: {
  claims: ProfileData['listedProfiles'];
  unavailableRepositories: ProfileData['unavailableRepositories'];
  /** Links members added by hand (AIV-P1-469): who added each, when, and where its read stands. */
  addedLinks?: ProfileData['addedLinks'];
  /** The CV's work links that could not be read, and how many past the cap were not read (AIV-P1-470). */
  cvLinks?: ProfileData['cvLinks'];
  cvLinksNotRead?: number;
  /** "Request evidence", for the members the server allows it; absent, no button is drawn. */
  onRequestEvidence: (() => void) | null;
  /** "Ask the candidate for this work another way" beside a CV link (AIV-P1-500): that link's request item. */
  onRequestLink?: ((sourceId: string) => void) | null;
}) {
  const t = useTranslations();
  return (
    <Card>
      <ul className="flex flex-col gap-4.5">
        {claims.map((claim) => (
          <li key={claim.id}>
            <article aria-labelledby={`listed-${claim.id}`} className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <h3 id={`listed-${claim.id}`} className="flex-[1_1_200px] text-card text-text">
                  {t(`candidateProfile.listedProfile.${claim.status === 'pending' ? 'pendingTitle' : 'title'}`)}
                </h3>
                {/* SAFETY: a claim is called a claim and never verified (AGENTS.md 1.6). */}
                <ProvenanceTag provenance="claim" label={t('evidence.strength.claim')} />
              </div>
              <p className="text-body text-text">{t('rubric.strengthMeaning.claim')}</p>
              {claim.login && (
                <p className="font-mono text-meta text-text-2">
                  {t('candidateProfile.listedProfile.login', { login: claim.login })}
                </p>
              )}
              <p className="max-w-[72ch] text-meta text-text-2">
                <strong className="font-semibold text-text">{t('candidateProfile.limit')}</strong>{' '}
                {t(`candidateProfile.listedProfile.${claim.status === 'pending' ? 'pendingLimit' : 'limit'}`)}
              </p>
              {claim.readerAppUnavailable && <AppUnavailableLine />}
              {onRequestEvidence && claim.status !== 'pending' && (
                <div>
                  <IconButton
                    label={t('evidenceRequests.open')}
                    aria-label={t('candidateProfile.listedProfile.request')}
                    icon={<MailQuestion aria-hidden="true" className="size-4" />}
                    onClick={onRequestEvidence}
                  />
                </div>
              )}
            </article>
          </li>
        ))}
        {unavailableRepositories.map((repository) => (
          <li key={repository.sourceId}>
            <article aria-labelledby={`unread-${repository.sourceId}`} className="flex flex-col gap-2.5">
              <h3 id={`unread-${repository.sourceId}`} className="text-card text-text">
                {t('candidateProfile.unreadRepository.title')}
              </h3>
              {repository.url && <p className="font-mono text-meta text-text-2">{repository.url}</p>}
              <AppUnavailableLine />
            </article>
          </li>
        ))}
        {cvLinks.map((link) => (
          <li key={link.sourceId}>
            <article aria-labelledby={`cv-link-${link.sourceId}`} className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <h3 id={`cv-link-${link.sourceId}`} className="flex-[1_1_200px] text-card text-text">
                  {t('candidateProfile.cvLink.title', { reason: t(`candidateProfile.cvLink.reason.${link.reason}`) })}
                </h3>
                {/* SAFETY: nothing was read, so it is a claim and counts zero (AGENTS.md 1.6). */}
                <ProvenanceTag provenance="claim" label={t('evidence.strength.claim')} />
              </div>
              {link.url && <p className="font-mono text-meta break-all text-text-2">{link.url}</p>}
              <p className="max-w-[72ch] text-meta text-text-2">
                <strong className="font-semibold text-text">{t('candidateProfile.limit')}</strong>{' '}
                {t(link.via === 'portal' ? 'candidateProfile.cvLink.limitAnswer' : 'candidateProfile.cvLink.limit')}
              </p>
              {/* A link sent as an answer is not asked about again: the candidate has just been asked (AIV-P1-500). */}
              {onRequestLink && link.via === 'cv' && (
                <div>
                  <IconButton
                    // Its own name: the profile's "Request evidence" must stay the only one by that exact name.
                    label={t('candidateProfile.cvLink.request')}
                    icon={<MailQuestion aria-hidden="true" className="size-4" />}
                    onClick={() => onRequestLink(link.sourceId)}
                  />
                </div>
              )}
            </article>
          </li>
        ))}
        {addedLinks.map((link) => (
          <li key={link.sourceId}>
            <article aria-labelledby={`added-${link.sourceId}`} className="flex flex-col gap-2.5">
              <h3 id={`added-${link.sourceId}`} className="text-card text-text">
                {t('candidateProfile.addedLink.title')}
              </h3>
              {link.url && <p className="font-mono text-meta break-all text-text-2">{link.url}</p>}
              <p className="text-meta text-text-2">
                {t('candidateProfile.addedLink.line', {
                  mine: String(link.mine),
                  name: link.by ?? t('candidateProfile.addedLink.someone'),
                  at: new Date(link.at),
                  state: t(`candidateProfile.addedLink.state.${link.state}`),
                })}
              </p>
            </article>
          </li>
        ))}
      </ul>
      {cvLinksNotRead > 0 && (
        <p className="mt-4.5 text-meta text-text-2">
          {t('candidateProfile.cvLink.notRead', { count: cvLinksNotRead })}
        </p>
      )}
    </Card>
  );
}

/** The status line: an icon and words, never colour alone (AGENTS.md 4). */
function AppUnavailableLine() {
  const t = useTranslations();
  return (
    <p className="flex max-w-[72ch] items-start gap-2 text-meta text-text-2 [&>svg]:mt-0.5">
      {icon(<path d="M12 8v5m0 3.5v.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" />)}
      {t('candidateProfile.listedProfile.appUnavailable')}
    </p>
  );
}
