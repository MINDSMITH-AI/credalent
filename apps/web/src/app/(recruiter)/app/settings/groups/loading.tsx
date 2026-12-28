import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Card } from '@credalent/ui';
import { GroupsHeader } from './GroupsHeader.tsx';

/** Two cards in the groups' shape; no name is held here. */
export default async function GroupsLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <GroupsHeader />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card loading loadingLabel={t('members.groups.loading')} />
        <Card loading />
      </div>
    </>
  );
}
