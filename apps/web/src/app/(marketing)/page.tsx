import { jobTypeChoices } from '@credalent/jobs';
import { isFocusJobType } from '@/features/workspace-signup/domain/signup.ts';
import { PublicFooter } from '@credalent/ui';
import { log } from '@credalent/observability';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Benefits } from '@/features/marketing-home/components/Landing.tsx';
import { hiringExamples } from '@/features/marketing-home/components/HiringExamples.tsx';
import { HiringGuide, FamilyGuide, ProductTour } from './Guides.tsx';
import { MarketingHome } from '@/features/marketing-home/components/MarketingHome.tsx';

import { TrustAndPilot } from '@/features/marketing-home/components/TrustAndPilot.tsx';
import { column } from '@/features/marketing-home/domain/layout.ts';
import { links, policyLinks } from '@/features/marketing-home/domain/links.ts';
import { citeExact, heroCandidate as h } from '@/features/marketing-home/domain/hero.ts';
import { trustPrinciples, valueKeys } from '@/features/marketing-home/domain/sections.ts';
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
const mark = (chunks: ReactNode) => <span className="text-score-fill">{chunks}</span>;

const mintSpan = (chunks: ReactNode) => <span className="text-brand-mint">{chunks}</span>;
const line = (chunks: ReactNode) => <span className="block">{chunks}</span>;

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
    // Keep the page available if the published catalogue cannot be read.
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
  const steps = hiringExamples(t, t('score.backedUpToCompact', h));
  const desk = signedIn ? t('access.goToDesk') : undefined;
  const questions = [
    'qa_test_automation',
    'software_engineering',
    'ai_llm_engineering',
    'product_design',
    'sales',
    'data_ml',
    'devops_sre',
    'product_management',
    'forward_deployed_engineering',
    'technical_writing_support',
  ] as const;
  // The fallback (AIV-P1-691) is not a role family to sell.
  const rows = catalogue
    ? jobTypeChoices(catalogue)
        .filter(isFocusJobType)
        .map((j) => {
          const key = questions.find((k) => k === j.key);
          return {
            key: j.key,
            family: j.label,
            evidence: j.evidence,
            question: key ? t(`home.roleFamilies.questions.${key}`) : t('home.roleFamilies.fallback'),
          };
        })
    : [];
  const evidence = t('home.card.evidence');
  return (
    <MarketingHome
      footer={
        <PublicFooter
          wordmark={t('app.title')}
          columnClassName={column}
          navLabel={t('publicShell.footer.label')}
          links={[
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
        desk,
        eyebrow: t('home.eyebrow'),
        headline: t.rich('home.headline', { mark, line }),
        lead: t('home.lead'),
        createWorkspace: t('home.createWorkspace'),
        tour: (
          <ProductTour
            steps={steps}
            labels={{
              title: t('home.tour.title'),
              open: t('home.seeProduct'),
              close: t('home.tour.close'),
              back: t('home.tour.back'),
              next: t('home.tour.next'),
              finish: t('home.tour.finish'),
              sample: t('home.how.illustrative'),
              counts: steps.map((_, i) => t('home.tour.count', { current: i + 1, total: steps.length })),
            }}
          />
        ),
        reassurance: t('home.reassurance'),
      }}
      card={{
        backed: h.backed,
        upTo: h.upTo,
        evidence,
        citations: citeExact(evidence, t('home.card.cited'), 'checkout-e2e'),
        labels: {
          name: t('home.card.name'),
          role: t('home.card.shortRole'),
          sample: t('home.card.sample'),
          unit: t('home.card.unit'),
          view: t('home.card.view'),
          close: t('home.tour.close'),
          backedTitle: t('home.card.backedTitle'),
          question: t('home.card.question'),
          limit: t('home.card.limit'),
          summary: t('home.card.summary'),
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
      <Benefits
        items={valueKeys.map((key) => ({ title: t(`home.values.${key}.title`), body: t(`home.values.${key}.body`) }))}
      />
      <HiringGuide
        id="how-it-works"
        eyebrow={t('home.nav.howItWorks')}
        title={t.rich('home.how.title', { mark })}
        jobTitle={t('home.card.shortRole')}
        sample={t('home.tour.sample')}
        steps={steps}
      />
      <FamilyGuide
        title={t.rich('home.roleFamilies.title', { mark })}
        eyebrow={t('home.nav.roles')}
        rows={rows}
        ask={t('home.roleFamilies.ask')}
        unavailable={t('home.roleFamilies.unavailable')}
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
      <TrustAndPilot
        id="why-trust-it"
        eyebrow={t('home.nav.trust')}
        trustTitle={t.rich('home.trust.title', { mark })}
        principles={trustPrinciples.map((key) => ({
          title: t(`home.trust.principles.${key}.title`),
          body: t(`home.trust.principles.${key}.body`),
        }))}
        href={desk ? links.product : links.signUp}
        pilotTitle={t.rich('home.pilot.title', { mark: mintSpan })}
        pilotBody={t('home.pilot.body')}
        action={desk ?? t('home.createWorkspace')}
      />
    </MarketingHome>
  );
}
