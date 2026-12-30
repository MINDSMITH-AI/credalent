import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { operatorMay } from '@credalent/ops';
import { companyOwnerCard, companyPeople, companyPlaces, platformOperator } from '@/server/operator';
import { CompanyPeopleClient } from './CompanyPeopleClient.tsx';

// No workspace is read for the title: the tab names the page, never a company or a person.
export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('company.people_view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.companyPeople.metaTitle') };
}

// The people in one customer company (AIV-P2-204, A-WorkspacePeople.dc.html). The id is opaque; anything that is not a
// workspace is a 404. `companyPeople` records the opening before it reads a person. Loading and error: this folder's.
// The "Places" and "Change the owner" cards (AIV-P2-205) are read only for a role that may do them: each read checks
// its own action again, so a role without the right is given no card and no figures.
export default async function CompanyPeoplePage({ params }: PageProps<'/ops/workspaces/[id]/people'>) {
  const { role } = await platformOperator('company.people_view');
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await companyPeople(id.data) : null;
  if (!found) notFound();
  const { workspace, rows, now, help } = found;
  const cards = {
    ...(operatorMay(role, 'places.give') && { places: await companyPlaces(workspace.id) }),
    ...(operatorMay(role, 'company.owner') && { owner: await companyOwnerCard(workspace.id) }),
  };
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      {/* The company's name, its breadcrumb and the tabs are the layout's (AIV-P2-245). */}
      <p className="text-meta text-text-3">{t('ops.companyPeople.subtitle')}</p>
      <CompanyPeopleClient workspaceId={workspace.id} rows={rows} now={now} help={help} {...cards} />
    </>
  );
}
