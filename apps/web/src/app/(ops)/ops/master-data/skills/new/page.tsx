import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SkillFormClient } from '../../RecordFormClients.tsx';
import { masterDataHref, skillReviewHref } from '@/features/ops/domain/masterData.ts';
import { pendingSkillProposals, platformOperator } from '@/server/operator';
import { RecordPage, recordModel } from '../../RecordPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.edit');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.skills.add') };
}

// Add a skill, or with `?proposal=<id>` approve that review-queue proposal: the form opens on its name and excerpt, and
// the save publishes the skill and settles the proposal. A proposal that is gone or already decided is a 404.
export default async function NewSkillPage({ searchParams }: PageProps<'/ops/master-data/skills/new'>) {
  await platformOperator('master_data.edit');
  const { proposal } = await searchParams;
  const [t, draft, pending] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    recordModel(),
    typeof proposal === 'string' ? pendingSkillProposals() : undefined,
  ]);
  const found = typeof proposal === 'string' ? pending?.find((p) => p.id === proposal) : undefined;
  if (typeof proposal === 'string' && !found) notFound();
  const seed = found && { id: found.id, name: found.name, categoryGuess: found.categoryGuess, excerpt: found.excerpt };
  return (
    <RecordPage
      title={seed ? t('ops.catalogue.review.approve.title', { name: seed.name }) : t('ops.catalogue.skills.add')}
      trail={[
        { href: masterDataHref('skills'), label: t('ops.catalogue.lists.names.skills') },
        ...(seed ? [{ href: skillReviewHref, label: t('ops.catalogue.review.title') }] : []),
      ]}
    >
      <SkillFormClient key={draft.version} draft={draft} seed={seed} />
    </RecordPage>
  );
}
