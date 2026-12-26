import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { masterDataHref } from '@/features/ops/domain/masterData.ts';
import { proposalRows } from '@/features/ops/domain/skillReview.ts';
import { operatorMay } from '@credalent/ops';
import { pendingSkillProposals, platformOperator } from '@/server/operator';
import { MasterDataHeader } from '@/features/ops/components/MasterDataFrame.tsx';
import { recordModel } from '../../RecordPage.tsx';
import { SkillReviewClient } from './SkillReviewClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('master_data.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.catalogue.review.title') };
}

// The proposed skills waiting for an operator. Operators only; nothing here is a skill until it is approved.
export default async function SkillReviewPage() {
  const { role } = await platformOperator('master_data.view');
  const [t, draft, proposals] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    recordModel(),
    pendingSkillProposals(),
  ]);
  const skills = { href: masterDataHref('skills'), label: t('ops.catalogue.lists.names.skills') };
  return (
    <>
      <MasterDataHeader
        page="review"
        title={t('ops.catalogue.review.title')}
        subtitle={t('ops.catalogue.list.subtitles.review')}
        trail={[skills]}
      />
      <SkillReviewClient
        draft={draft}
        rows={proposalRows(proposals)}
        readOnly={!operatorMay(role, 'master_data.edit')}
      />
    </>
  );
}
