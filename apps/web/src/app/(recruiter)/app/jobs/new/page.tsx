import { requireFeature } from '@/server/requireFeature';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { FALLBACK_JOB_TYPE, isOffered, offeredJobTypes, SENIORITY_LEVELS, SENIORITY_TRACKS } from '@credalent/jobs';
import { Breadcrumb } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { defaultJobType, fallbackJobType, jobTypeOptions } from '@/features/job-new/domain/jobNew.ts';
import { earlierJobOptions, newJobOptions, templateOptions } from '@/features/job-new/services/newJobOptions.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { getCatalogue } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { NewJob } from './NewJob.tsx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('jobNew.title') };
}

export default async function NewJobPage() {
  // `job.create` first, so an interviewer or hiring owner gets "You do not have access to add jobs." (./forbidden.tsx).
  const result = await inActiveWorkspace(async (ctx) => ({
    ...(await newJobOptions(ctx)),
    earlierJobs: await earlierJobOptions(ctx),
    templates: await templateOptions(ctx),
    draftScope: `${ctx.workspaceId}:${ctx.userId}`,
  }));
  // No workspace yet: the recruiter layout shows the create-workspace page instead of this one.
  if (!result) return null;
  await requireScreen('jobs');
  // AIV-P5-070: after `job.create` above; at the limit there is no form.
  const back = await getTranslations(defaultLocale, defaultTimeZone);
  const locked = await requireFeature('core.jobs', { href: '/app/jobs', label: back('shell.nav.jobs') });
  if (locked) return locked;
  const { hiringOwners, clients, hiringFocus, earlierJobs, templates, draftScope } = result.value;
  // The published version only (ADR-013 point 15). A failed read throws to ./error.tsx: never a list from code.
  const published = await getCatalogue().getPublishedCatalogue();
  const { version, families, jobTypes, regions, packs, competencies } = published;
  // The entries only, not who published them: this goes to the browser.
  const catalogue = { version, families, jobTypes, regions, packs, competencies };
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <NewJob
        breadcrumb={
          <Breadcrumb
            label={t('breadcrumb.label')}
            items={[
              <Link key="jobs" href="/app/jobs">
                {t('shell.nav.jobs')}
              </Link>,
              t('jobNew.title'),
            ]}
          />
        }
        title={t('jobNew.title')}
        catalogue={catalogue}
        defaultJobType={defaultJobType(hiringFocus, catalogue)}
        jobTypes={jobTypeOptions(catalogue).map((option) => ({
          ...option,
          optionLabel: option.deprecated ? t('jobNew.deprecatedOption', { label: option.label }) : option.label,
        }))}
        seniority={SENIORITY_TRACKS.map((track) => ({
          value: track,
          label: t(`seniority.tracks.${track}`),
          levels: SENIORITY_LEVELS[track].map((level) => ({ value: level, label: t(`seniority.levels.${level}`) })),
        }))}
        hiringOwners={hiringOwners}
        clients={clients}
        earlierJobs={earlierJobs}
        templates={templates}
        draftScope={draftScope}
        // The skills "Add a skill" suggests: the published catalogue's offered ones, by name and the other names they are known by.
        skillOptions={published.skills.filter(isOffered).map((skill) => ({
          key: skill.key,
          name: skill.name,
          names: [skill.name, ...skill.aliases.map((a) => a.alias)],
        }))}
        labels={{
          steps: t('jobNew.steps'),
          stepDone: t('jobNew.stepDone'),
          theJob: t('jobNew.theJob'),
          stepList: [t('jobNew.step1'), t('jobNew.step2'), t('jobNew.step3')],
          jobType: t('jobNew.jobType'),
          jobTypeHint: t('jobNew.jobTypeHint'),
          // The published catalogue's own count: an operator can add job types (ADR-013).
          jobTypeCoverage: t('jobNew.jobTypeCoverage', {
            count: offeredJobTypes(catalogue).filter((type) => type.key !== FALLBACK_JOB_TYPE).length,
            fallback: fallbackJobType(catalogue) ? 'yes' : 'no',
          }),
          chooseJobType: t('jobNew.chooseJobType'),
          seniorityTrack: t('jobNew.seniorityTrack'),
          seniorityNotSet: t('jobNew.seniorityNotSet'),
          seniorityHint: t('jobNew.seniorityHint'),
          seniorityLevel: t('jobNew.seniorityLevel'),
          chooseLevel: t('jobNew.chooseLevel'),
          evidence: t('jobNew.evidence'),
          paste: {
            drop: t('jobNew.paste.drop'),
            choose: t('jobNew.paste.choose'),
            limits: t('jobNew.paste.limits'),
            reading: t('jobNew.paste.reading'),
            addNotes: t('jobNew.paste.addNotes'),
            notes: t('jobNew.paste.notes'),
            notesOptional: t('jobNew.paste.notesOptional'),
            notesHint: t('jobNew.paste.notesHint'),
            workMode: t('jobNew.paste.workMode'),
            workModeNotStated: t('jobNew.paste.workModeNotStated'),
            workModes: {
              on_site: t('jobNew.paste.workModes.on_site'),
              hybrid: t('jobNew.paste.workModes.hybrid'),
              remote: t('jobNew.paste.workModes.remote'),
            },
          },
          title: t('jobNew.jobTitle'),
          description: t('jobNew.description'),
          descriptionHint: t('jobNew.descriptionHint'),
          placeholderIntro: t('jobNew.placeholderIntro'),
          team: t('jobNew.team'),
          department: t('jobNew.department'),
          client: t('jobNew.client'),
          ourTeam: t('jobNew.clientOurTeam'),
          location: t('jobNew.location'),
          optional: t('jobNew.optional'),
          hiringOwner: t('jobNew.hiringOwner'),
          notChosen: t('jobNew.notChosen'),
          noHiringOwner: t('jobNew.noHiringOwner'),
          inviteAfterSave: t('jobNew.inviteAfterSave'),
          editDetails: t('jobNew.editDetails'),
          submit: t('jobNew.submit'),
          drafting: t('jobNew.drafting'),
          draftingTime: t('jobNew.draftingTime'),
          save: t('forms.save'),
          submitting: t('jobNew.submitting'),
          cancel: t('forms.cancel'),
          discardTitle: t('jobNew.discardTitle'),
          discardBody: t('jobNew.discardBody'),
          discard: t('jobNew.discard'),
          keepEditing: t('jobNew.keepEditing'),
          close: t('jobNew.close'),
          restored: t('jobNew.restored'),
          startAgain: t('jobNew.startAgain'),
          saveDraft: t('jobNew.saveDraft'),
          draftSaved: t('jobNew.draftSaved'),
          draftNotKept: t('jobNew.draftNotKept'),
          unsaved: t('forms.unsaved'),
          leaveTitle: t('jobNew.leaveTitle'),
          leaveBody: t('jobNew.leaveBody'),
          stay: t('jobNew.stay'),
          leave: t('jobNew.leave'),
          errors: {
            title: t('jobNew.errors.title'),
            jobType: t('jobNew.errors.jobType'),
            seniority: t('jobNew.errors.seniority'),
            description: t('jobNew.errors.description'),
            failed: t('jobNew.errors.failed'),
            saveFailed: t('access.saveFailed'),
            saveForbidden: t('access.saveForbidden'),
            limit: t('jobNew.errors.limit'),
          },
          redraft: {
            title: t('jobNew.redraft.title'),
            body: t('jobNew.redraft.body'),
            confirm: t('jobNew.redraft.confirm'),
            cancel: t('jobNew.redraft.cancel'),
            unnamed: t('jobDraft.newCompetency'),
          },
        }}
      />
    </>
  );
}
