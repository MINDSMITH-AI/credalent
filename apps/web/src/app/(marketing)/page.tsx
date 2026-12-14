import { offeredJobTypes } from '@credalent/jobs';
import { PublicFooter } from '@credalent/ui';
import { log } from '@credalent/observability';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { HowItWorks } from '@/features/marketing-home/components/HowItWorks.tsx';
import { MarketingHome } from '@/features/marketing-home/components/MarketingHome.tsx';
import { RoleFamilies } from '@/features/marketing-home/components/RoleFamilies.tsx';
import { TrustAndPilot } from '@/features/marketing-home/components/TrustAndPilot.tsx';
import { column } from '@/features/marketing-home/domain/layout.ts';
import { links, policyLinks } from '@/features/marketing-home/domain/links.ts';
import { citeExact, heroCandidate as h } from '@/features/marketing-home/domain/hero.ts';
import { howSteps, trustPrinciples, valueKeys } from '@/features/marketing-home/domain/sections.ts';
import { ROLE_REQUEST_NOTE_MAX } from '@/features/marketing-home/domain/roleRequest.ts';
import { getSessionUserId } from '@/server/auth';
import { pilotMode } from '@/server/flags';
import { getTeamInbox } from '@/server/notifications';
import { ThemeControl } from '../ThemeControl.tsx';
import { RoleRequest } from './RoleRequest.tsx';
import { getCatalogue } from '@/server/jobs';
// The website's motion stylesheet: here, because a feature's components/ holds .tsx only (ADR-003).
import './marketing.css';

// The headline's last words, in the brand colour; the highlighter is for cited evidence only.
const mark = (chunks: ReactNode) => <span className="text-brand">{chunks}</span>;

const mintSpan = (chunks: ReactNode) => <span className="text-brand-mint">{chunks}</span>;
const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // The whole title, not the "%s · Credalent" template: the home page names the product and the promise (AIV-P5-005).
  return { title: { absolute: t('home.seo.title') }, description: t('home.lead'), alternates: { canonical: '/' } };
}

// Public: the website (AIV-P5-001). It reads only whether a recruiter session exists (never who), and no candidate data; the job types come from the published
// catalogue (ADR-013 point 15).
export default async function WebsitePage() {
  const [t, signedIn, catalogue] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    getSessionUserId().then(
      (id) => id !== null,
      () => false,
    ),
    // A failed read leaves out the role families, never a list from code; the rest of the website still renders.
    getCatalogue()
      .getPublishedCatalogue()
      .catch((error: unknown) => {
        log.error(
          { area: 'website', 'error.type': error instanceof Error ? error.name : 'unknown' },
          'catalogue failed',
        );
        return null;
      }),
  ]);
  const evidence = t('home.card.evidence');
  return (
    <MarketingHome
      footer={
        <PublicFooter
          columnClassName={column}
          navLabel={t('publicShell.footer.label')}
          links={[
            { label: t('home.nav.howItWorks'), href: links.howItWorks },
            { label: t('home.nav.roles'), href: links.roles },
            { label: t('home.nav.trust'), href: links.trust },
            { label: t('home.signIn'), href: links.signIn },
            ...(pilotMode() ? [] : [{ label: t('home.nav.candidates'), href: links.candidates }]),
            ...policyLinks.map(({ key, href }) => ({ label: t(`publicShell.footer.${key}`), href })),
          ]}
          // shortcut: the year is read from the system clock here; take it from the Clock port when the web app has one.
          copyright={t('publicShell.footer.copyright', { year: new Date().getUTCFullYear() })}
          residency={t('publicShell.footer.residency')}
          themeControl={<ThemeControl />}
        />
      }
      labels={{
        wordmark: t('app.title'),
        homeLabel: t('home.nav.home'),
        navLabel: t('home.nav.label'),
        menu: t('home.nav.menu'),
        howItWorks: t('home.nav.howItWorks'),
        roles: t('home.nav.roles'),
        trust: t('home.nav.trust'),
        candidates: pilotMode() ? undefined : t('home.nav.candidates'),
        signIn: t('home.signIn'),
        createWorkspaceShort: t('home.nav.createWorkspace'),
        desk: signedIn ? t('access.goToDesk') : undefined,
        eyebrow: t('home.eyebrow'),
        headline: t.rich('home.headline', { mark }),
        lead: t('home.lead'),
        createWorkspace: t('home.createWorkspace'),
        seeProduct: t('home.seeProduct'),
        seeProductHref: signedIn ? links.product : links.howItWorks,
        reassurance: t('home.reassurance'),
      }}
      card={{
        backed: h.backed,
        upTo: h.upTo,
        evidence,
        citations: citeExact(evidence, t('home.card.cited'), 'checkout-e2e'),
        labels: {
          name: t('home.card.name'),
          role: t('home.card.role', { rank: h.rank, total: h.total }),
          scoreName: t('home.card.scoreName', h),
          backed: t('home.card.backed', h),
          caption: t('home.card.caption', h),
          upTo: t('home.card.upTo', h),
          unavailable: t('home.card.unavailable'),
          competency: t('home.card.competency'),
          weight: t('home.card.weight', { weight: h.weight }),
          strength: t('home.card.strength'),
          provenance: t('home.card.provenance'),
          markLabel: t('home.card.markLabel'),
          sources: t('home.card.sources'),
          sourceRepo: t('home.card.sourceRepo'),
          sourceCi: t('home.card.sourceCi'),
          synthetic: t('home.card.synthetic'),
        },
      }}
    >
      <HowItWorks
        values={valueKeys.map((key) => ({
          key,
          title: t(`home.values.${key}.title`),
          body: t(`home.values.${key}.body`),
        }))}
        title={t('home.how.title')}
        steps={howSteps.map((key) => ({
          key,
          title: t(`home.how.steps.${key}.title`),
          caption: t(`home.how.steps.${key}.caption`),
        }))}
        illustrative={t('home.how.illustrative')}
        visual={{
          ringLabel: t('score.backedUpToCompact', { backed: h.backed, upTo: h.upTo }),
          ringUnit: t('home.how.unit'),
          mixLabel: t('home.how.mixLabel', { backed: 5, claim: 3, unknown: 2 }),
          unavailable: t('score.unavailable'),
        }}
        sample={{ backed: h.backed, upTo: h.upTo }}
      />
      {catalogue && (
        <RoleFamilies
          title={t('home.roleFamilies.title')}
          lead={t('home.roleFamilies.lead')}
          noPublicWork={t('home.roleFamilies.noPublicWork')}
          familyHeader={t('home.roleFamilies.family')}
          evidenceHeader={t('home.roleFamilies.evidence')}
          rows={offeredJobTypes(catalogue).map((j) => ({ key: j.key, family: j.label.en, evidence: j.evidence.en }))}
          more={t.rich('home.roleFamilies.more', { strong })}
          request={
            // Hidden where nothing can be sent: OUTBOUND off (the pilot) or no team inbox set (AIV-P5-014).
            getTeamInbox() && (
              <RoleRequest
                labels={{
                  button: t('home.roleFamilies.request.button'),
                  title: t('home.roleFamilies.request.title'),
                  description: t('home.roleFamilies.request.description'),
                  close: t('home.roleFamilies.request.close'),
                  name: t('home.roleFamilies.request.name'),
                  email: t('home.roleFamilies.request.email'),
                  role: t('home.roleFamilies.request.role'),
                  rolePlaceholder: t('home.roleFamilies.request.rolePlaceholder'),
                  note: t('home.roleFamilies.request.note'),
                  optional: t('home.roleFamilies.request.optional'),
                  honeypot: t('home.roleFamilies.request.honeypot'),
                  send: t('home.roleFamilies.request.send'),
                  sent: t('home.roleFamilies.request.sent'),
                  limited: t('home.roleFamilies.request.limited'),
                  failed: t('home.roleFamilies.request.failed'),
                  errors: {
                    name: t('home.roleFamilies.request.errors.name'),
                    email: t('home.roleFamilies.request.errors.email'),
                    role: t('home.roleFamilies.request.errors.role'),
                    note: t('home.roleFamilies.request.errors.note', { max: ROLE_REQUEST_NOTE_MAX }),
                  },
                }}
              />
            )
          }
        />
      )}
      <TrustAndPilot
        trustTitle={t('home.trust.title')}
        principles={trustPrinciples.map((key) => ({
          title: t(`home.trust.principles.${key}.title`),
          body: t(`home.trust.principles.${key}.body`),
        }))}
        pilotEyebrow={t('home.pilot.eyebrow')}
        pilotTitle={t.rich('home.pilot.title', { mark: mintSpan })}
        pilotBody={t('home.pilot.body')}
        createWorkspace={t('home.createWorkspace')}
      />
    </MarketingHome>
  );
}
