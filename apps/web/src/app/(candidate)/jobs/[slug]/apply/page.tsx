import { isSignedUp } from '@credalent/candidate-accounts';
import { normalizeApplySource } from '@credalent/intake';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { SLUG } from '@credalent/jobs';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { signUpHref } from '@/features/candidate-account/domain/signup.ts';
import { signInHref } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getApplyReads } from '@/server/apply';
import { getCandidateAccounts, identityEmail } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';
import { ApplyView } from './ApplyView.tsx';

type Props = PageProps<'/jobs/[slug]/apply'>;

// One read per request, shared by the title and the page. An open job only: a job taken down, or a slug no job had,
// renders the job's not-found.tsx ("This job is no longer open") with a 404.
const target = cache(async (slug: string) =>
  // Slugs are at most 100 characters (the job page's own bound), so a longer one is no job: skip the read.
  slug.length <= 100 && SLUG.test(slug) ? getApplyReads().findApplyTarget(slug) : null,
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const found = await target((await params).slug);
  return {
    robots: { index: false, follow: false },
    title:
      found && 'title' in found
        ? t('candidate.apply.pageTitle', { title: found.title })
        : t('candidate.job.closedTitle'),
  };
}

// Needs a free candidate account (AIV-P3-016): signed out goes to sign-in, an account with no full name and kind of work
// yet to sign-up, and both return here. The name, email and location are filled in from the account, which is always the
// session user's. The workspace, job and weights never leave the server: the page passes on the title and the two
// competencies to ask for.
export default async function ApplyPage({ params, searchParams }: Props) {
  candidateSite();
  const slug = (await params).slug;
  const found = await target(slug);
  if (!found) notFound();
  // Past its close day (AIV-P3-017): the job's page says when applications closed.
  if ('closedOn' in found) redirect(`/jobs/${slug}`);
  // Only the exact LinkedIn tag is kept on the way through sign-in and sign-up; every other value drops (AIV-P3-018).
  const source = normalizeApplySource((await searchParams).source);
  const here = source === 'linkedin' ? `/jobs/${slug}/apply?source=linkedin` : `/jobs/${slug}/apply`;
  const userId = await getCandidateSessionUserId();
  if (!userId) redirect(signInHref(here));
  const accounts = getCandidateAccounts();
  const account = await accounts.withAccount(userId, (ctx) => accounts.getMyAccount(ctx));
  if (!isSignedUp(account)) redirect(signUpHref(here));
  return (
    <ApplyView
      title={found.title}
      slug={slug}
      competencies={found.competencies}
      competencyCount={found.competencyCount}
      email={(await identityEmail(userId)) ?? ''}
      prefill={{ fullName: account.fullName ?? '', location: account.location ?? '' }}
      source={source}
    />
  );
}
