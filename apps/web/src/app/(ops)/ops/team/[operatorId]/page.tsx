import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { platformOperator, teamPerson } from '@/server/operator';
import { TeamPersonClient } from './TeamPersonClient.tsx';

// The address carries the team row's opaque id only, never an email; anything that is not a person on the team is a 404.
const load = async (params: PageProps<'/ops/team/[operatorId]'>['params']) => {
  const id = z.uuid().safeParse((await params).operatorId);
  return id.success ? teamPerson(id.data) : null;
};

export async function generateMetadata({ params }: PageProps<'/ops/team/[operatorId]'>): Promise<Metadata> {
  await platformOperator('team.manage');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // The tab title names the section, never the person: a title travels to history and telemetry.
  return { title: (await load(params)) ? t('ops.team.person.title') : t('ops.team.title') };
}

// One person in the team (AIV-P2-203, A-TeamPerson.dc.html). The layout above has checked the policy; so does this.
export default async function TeamPersonPage({ params }: PageProps<'/ops/team/[operatorId]'>) {
  await platformOperator('team.manage');
  const person = await load(params);
  if (!person) notFound();
  return <TeamPersonClient person={person} />;
}
