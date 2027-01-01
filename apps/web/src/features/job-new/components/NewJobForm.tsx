// Pilot-JobNew artboard (docs/01-design/artboards/Pilot-JobNew.dc.html) and, for the job card beside the competencies,
// R-JobNew (AIV-P1-507), AIV-P1-670. Deviations:
// - The pilot shell (nav of Jobs and Candidates, top search, "Ask Credalent") is not ported: it is not this ticket.
// - The steps read Paste, Review, Open as drawn. Open is Save, then the hiring owner's approval, which opens the
//   job to candidates (AIV-P1-668): "Open" is how the artboard names that step; no approval word fits it better.
// - Before drafting the page also shows the right column (the earlier-job and role-template pickers and the draft heading);
//   the artboard's first step holds only the box, notes, "Draft competencies" and the link.
// - The artboard's "Reuse competencies from an earlier job" link is the existing earlier-jobs picker, unchanged.
// - Your notes are kept in the draft and saved with the job; they do not reach competency drafting yet (that needs a new prompt
//   version of jobs.draftCompetencies: a follow-up), and no screen shows them to candidates.
// - The job fields (title, job type, seniority, client or team, location, work mode, hiring owner) are the job card, shown once
//   there is a draft (or the description names no job type to draft for), prefilled from what Credalent read and editable. The
//   artboard's P3 title chips are read-only; the fields here stay editable until saved.
// - Once there is a draft, the description and notes collapse with the fields to one line (title and job type) and
//   "Edit job details" (AIV-P1-165), so the competencies lead.
// - The company read from the description fills the client when it is one the agency already has, else nothing (adding a
//   client is its own action); an in-house workspace gets it as the team name.
// - Copy follows the plain-words pass (AIV-P1-165 §15: "scoring guide", competencies explained), not the artboard's terms.
// - Re-drafting over edited competencies first shows the shared preview-confirm card listing what will be replaced
//   (AIV-P2-064, AGENTS.md 1.5).
// - Save is drawn only once there is a draft to save (#677).
// - A job type not set yet follows the title; one already there is never replaced (AIV-P1-E23). The artboard starts from a
//   fixed job type (#677).
// - "Save draft" keeps the half-made job in this browser tab only, until it is closed (the AIV-P1-481 keep, sessionStorage): no job record, nothing assessed;
//   it is drawn once something was typed, and a plain line says where it is kept.
// - "We restored what you typed." with "Start again", and "Leave without saving?", are not on the artboard: they keep a
//   half-made job through a refresh or a click away (AIV-P1-481).
// - AIV-P1-556: the job type list groups each job type (a role) under its family, and "Seniority track" then
//   "Seniority" follow it; no artboard draws them yet (ArchIntelligence board 8 names them only).
// - AIV-P1-154: a line under "Job type" says which job types the pilot covers; the artboard has no such line.
// - AIV-P1-698 (artboard 3.2c): once there is a draft the job card sits above the summary and the two columns ("Your
//   description", sticky above 1100 px, and the competencies); the artboard draws no job card.
// - AIV-P1-775: "Applications close" on the job card, a line under "Draft competencies" while drafting, and "Save draft"
//   confirmed in the bottom bar beside its button (the bar then drops "Unsaved changes"): no artboard draws these.
import type { ReactNode } from 'react';
import {
  Button,
  Card,
  Dialog,
  DialogClose,
  DialogFooter,
  FormFooter,
  Input,
  Label,
  PreviewConfirmCard,
  Select,
  Steps,
  Textarea,
} from '@credalent/ui';
import { CloseDayField } from './CloseDayField.tsx';
import { PastCloseNote } from './PastCloseNote.tsx';
import { JobDescriptionBox } from './JobDescriptionBox.tsx';
import { JobFactsFields } from './JobFactsFields.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { dayAsDate, WORK_PATTERNS } from '@credalent/jobs';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import {
  byFamily,
  DESCRIPTION_MAX,
  NOTES_MAX,
  descriptionPlaceholder,
  TEXT_MAX,
  type JobTypeOption,
  type NewJobState,
} from '../domain/jobNew.ts';

type NewJobLabels = {
  /** AIV-P1-556: the seniority's two selects. */
  seniorityTrack: string;
  seniorityNotSet: string;
  seniorityHint: string;
  seniorityLevel: string;
  chooseLevel: string;
  steps: string;
  stepDone: string;
  theJob: string;
  stepList: readonly [string, string, string];
  jobType: string;
  jobTypeHint: string;
  /** AIV-P1-154: says the pilot covers only the listed job types. */
  jobTypeCoverage: string;
  chooseJobType: string;
  evidence: string;
  paste: {
    drop: string;
    choose: string;
    limits: string;
    reading: string;
    addNotes: string;
    notes: string;
    notesOptional: string;
    notesHint: string;
    workMode: string;
    workModeNotStated: string;
    workModes: Record<(typeof WORK_PATTERNS)[number], string>;
  };
  title: string;
  description: string;
  descriptionHint: string;
  placeholderIntro: string;
  team: string;
  department: string;
  client: string;
  /** The client picker's first option: the job is the agency's own (AIV-P1-056). */
  ourTeam: string;
  location: string;
  optional: string;
  hiringOwner: string;
  notChosen: string;
  noHiringOwner: string;
  /** "You can invite one once the job is saved.": Job saved offers "Invite a hiring owner" (AIV-P1-280). */
  inviteAfterSave: string;
  /** "Edit job details": opens the job fields again once they have collapsed to their summary. */
  editDetails: string;
  submit: string;
  drafting: string;
  /** AIV-P1-775: how long drafting usually takes, said while it runs. */
  draftingTime: string;
  save: string;
  submitting: string;
  cancel: string;
  discardTitle: string;
  discardBody: string;
  discard: string;
  keepEditing: string;
  close: string;
  restored: string;
  startAgain: string;
  saveDraft: string;
  /** Says the draft is kept in this browser tab until it is closed, not shared, and that no job exists yet. */
  draftSaved: string;
  draftNotKept: string;
  unsaved: string;
  leaveTitle: string;
  leaveBody: string;
  stay: string;
  leave: string;
  errors: {
    title: string;
    jobType: string;
    seniority: string;
    description: string;
    failed: string;
    saveFailed: string;
    saveForbidden: string;
    limit: string;
  };
  redraft: { title: string; body: string; confirm: string; cancel: string; unnamed: string };
};

type Option = { value: string; label: string };

type NewJobFormProps = {
  state: NewJobState;
  /** What reading the description does, above "Draft competencies" until there is a draft (AIV-P1-670). */
  draftHelp: string;
  /** Why the last draft failed, beside the button that asked for it (AIV-P1-800); null when it did not. */
  draftFailure?: string | null;
  /** "Draft competencies" also reads the description's details (the first draft only). */
  extract: boolean;
  /** The job card shows before there is a draft: a draft was tried (it needs a job type, or failed), so the recruiter fills the job in. */
  detailsNeeded: boolean;
  /** "We could not read the details. Fill them in on the next screen." when reading them failed; null otherwise. */
  detailsNotice: string | null;
  /** The description states pay that could not be read in full (AIV-P1-687). */
  salaryNotRead: boolean;
  /** A dropped or chosen file: its text fills the description (AIV-P1-670). */
  onFile: (file: File) => void;
  /** The plain message for a file that could not be read; null when the last one could. */
  fileMessage: string | null;
  reading: boolean;
  /** "Draft competencies" was asked with an empty description. */
  descriptionMissing?: boolean;
  /** "Save job and rubric": saves the job with rubric version 1 as a draft (AIV-P1-010). */
  action: (form: FormData) => void;
  pending: boolean;
  /** The required fields to fix, from the last save or draft. */
  errors: NewJobState['errors'];
  /** "Draft competencies" reads the form without posting it, so nothing is saved. */
  onDraft: (form: HTMLFormElement) => void;
  /** The competencies a re-draft would replace, while its preview asks; null when no preview is open. */
  replacing: readonly string[] | null;
  onConfirmRedraft: () => void;
  onCancelRedraft: () => void;
  /** Save was chosen: false blocks it (a competency to fix). The errors shown are now the save's. */
  onSaving: () => boolean;
  /** The kept competencies, posted with the job as `rubric`. */
  rubric: string;
  /** The ticked suggested skills, posted as `skills` (AIV-P1-560). */
  skills: string;
  drafting: boolean;
  /** Once competencies are drafted, saving is the step's primary action. */
  drafted: boolean;
  /** The recruiter reopened the job fields, which collapse to a one-line summary once there is a draft (AIV-P1-165). */
  detailsOpen: boolean;
  onDetailsOpenChange: (open: boolean) => void;
  /** The title as typed, for the summary line. */
  title: string;
  onTitleChange: (title: string) => void;
  /** Step 2, between the job fields and Save. */
  draftSection: ReactNode;
  /** "Your description" (AIV-P1-697, artboard 3.2c): what the draft took out of it, its own column; it draws nothing before a draft. */
  descriptionMap?: ReactNode;
  /** The summary strip above the two columns, once there is a draft (AIV-P1-698). */
  summary?: ReactNode;
  jobType: string;
  onJobTypeChange: (jobType: string) => void;
  /** The chosen seniority track, '' for "not set" (AIV-P1-556); its levels are the only ones offered. */
  seniorityTrack: string;
  onSeniorityTrackChange: (track: string) => void;
  /** The chosen level of that track, '' until chosen; the description may fill both (AIV-P1-687). */
  seniorityLevel: string;
  onSeniorityLevelChange: (level: string) => void;
  /** The two tracks with their levels, in ladder order, as the page words them. */
  seniority: readonly (Option & { levels: readonly Option[] })[];
  onInput: (form: HTMLFormElement) => void;
  /** The draft this tab kept was restored after a refresh (AIV-P1-481); "Start again" empties the page. */
  restored: boolean;
  onStartAgain: () => void;
  /** "Save draft": keeps the half-made job in this browser tab (sessionStorage); creates no job (AIV-P1-507). */
  onSaveDraft: () => void;
  draftSaved: boolean;
  draftNotKept: boolean;
  /** "Applications close" as the form holds it now, for the row above the collapsed fields. */
  closeDay: string;
  /** A link to another page was chosen with work unsaved: "Leave without saving?" asks (AIV-P1-481). */
  leaving: boolean;
  onStay: () => void;
  onLeave: () => void;
  /** Something was typed: "Discard" is offered only then (AIV-P1-382). */
  dirty: boolean;
  onCancel: () => void;
  discardOpen: boolean;
  onDiscardOpenChange: (open: boolean) => void;
  onDiscard: () => void;
  /** The job types the published catalogue offers, each with its label, "evidence that counts" line and starters. */
  /** `optionLabel`: the label as the select shows it (a deprecated type says so, in one message). */
  jobTypes: readonly (JobTypeOption & { optionLabel: string })[];
  hiringOwners: readonly Option[];
  /** An agency's clients; null for an in-house team, which names a team instead. */
  clients: readonly Option[] | null;
  labels: NewJobLabels;
};

const id = (field: string) => `job-new-${field}`;
// Stable, so focus moves to the summary once, when the first draft arrives: "Draft competencies" is disabled while it
// drafts, which drops the focus it had.
const focusOnMount = (element: HTMLElement | null) => element?.focus();
// A refused save remounts the form: the first field to fix takes focus and scrolls into view (AIV-P1-689). The form's ref
// runs after its children's, so it wins over the summary's `focusOnMount`.
const focusFirstInvalid = (form: HTMLFormElement | null) =>
  form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();

/** Notes the recruiter may add to the description (AIV-P1-670): kept in the draft and saved with the job. */
function Notes({ labels, defaultValue }: { labels: NewJobLabels['paste']; defaultValue: string }) {
  const [open, setOpen] = useState(defaultValue !== '');
  // Opened with the button, which then leaves: the box takes its focus. Restored notes do not take it.
  const [opened, setOpened] = useState(false);
  if (!open)
    return (
      <div>
        <Button
          size="compact"
          aria-expanded="false"
          aria-controls={id('notes')}
          onClick={() => {
            setOpened(true);
            setOpen(true);
          }}
        >
          <Plus aria-hidden="true" className="size-3.5" />
          {labels.addNotes}
        </Button>
      </div>
    );
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id('notes')}>
        {labels.notes}
        <span className="ms-1 font-normal text-text-2">{labels.notesOptional}</span>
      </Label>
      <Textarea
        id={id('notes')}
        name="notes"
        rows={4}
        maxLength={NOTES_MAX}
        defaultValue={defaultValue}
        ref={opened ? focusOnMount : undefined}
        aria-describedby={id('notes-hint')}
      />
      <p id={id('notes-hint')} className="text-meta text-text-2">
        {labels.notesHint}
      </p>
    </div>
  );
}

/** The job fields open above the button when a draft fails, and would push the reason off the screen. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' });

/** Add a job: "Paste" the description, then "Review" the job card and competencies (Pilot-JobNew artboard, AIV-P1-670). */
export function NewJobForm(props: NewJobFormProps) {
  const { state, errors, labels, jobType, pending } = props;
  const chosen = props.jobTypes.find((t) => t.value === jobType);
  const roles = byFamily(props.jobTypes);
  const tDays = useTranslations('applicationDates');
  const track = props.seniority.find((t) => t.value === props.seniorityTrack);
  const optional = <span className="ms-1 font-normal text-text-2">{labels.optional}</span>;
  // A field to fix is never hidden: the fields open again with their error.
  const showFields = props.drafted || props.detailsNeeded;
  const collapsed =
    props.drafted && !props.detailsOpen && !errors.title && !errors.jobType && !errors.seniority && !errors.facts;
  const twoColumns = props.drafted && Boolean(props.descriptionMap);
  return (
    <>
      <Steps label={labels.steps} steps={labels.stepList} current={props.drafted ? 1 : 0} doneLabel={labels.stepDone} />
      {state.error && (
        <p role="alert" className="text-body text-text">
          {labels.errors[state.feature ? 'limit' : state.error]}
        </p>
      )}
      {props.restored && (
        <output className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-body text-text">{labels.restored}</span>
          <Button size="compact" onClick={props.onStartAgain}>
            {labels.startAgain}
          </Button>
        </output>
      )}
      {/* Before a draft, "The job" beside the pickers (R-JobNew); after it, the job card above the summary and the two columns
          of artboard 3.2c. One tree for both, so the form's fields keep what was typed. */}
      <div
        className={
          props.drafted
            ? 'flex flex-col gap-4'
            : 'grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]'
        }
      >
        <Card as="section" aria-labelledby={id('the-job')} contentClassName="flex flex-col gap-3">
          <h2 id={id('the-job')} className="font-display text-section text-text">
            {labels.theJob}
          </h2>
          {/* Keyed on the result, so a refused submit shows the fields again with what was typed. */}
          <form
            id={id('form')}
            key={JSON.stringify(state)}
            ref={focusFirstInvalid}
            action={props.action}
            // Draft is the form's first submit button, so Enter in a field drafts; only Save posts the action.
            onSubmit={(e) => {
              if ((e.nativeEvent as SubmitEvent).submitter?.id === id('save')) {
                if (!props.onSaving()) e.preventDefault();
                return;
              }
              e.preventDefault();
              props.onDraft(e.currentTarget);
            }}
            onInput={(e) => props.onInput(e.currentTarget)}
            noValidate
            className={props.drafted ? 'flex max-w-3xl flex-col gap-3' : 'flex flex-col gap-3'}
          >
            <input type="hidden" name="rubric" value={props.rubric} />
            <input type="hidden" name="skills" value={props.skills} />
            <input type="hidden" name="extract" value={props.extract ? '1' : ''} />
            {props.drafted && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p tabIndex={-1} ref={focusOnMount} className="min-w-0 wrap-anywhere text-body font-bold text-text">
                  {[props.title.trim(), chosen?.label].filter(Boolean).join(' · ')}
                </p>
                <Button
                  size="compact"
                  aria-expanded={!collapsed}
                  aria-controls={id('fields')}
                  onClick={() => props.onDetailsOpenChange(collapsed)}
                >
                  {labels.editDetails}
                </Button>
                {/* Shown folded or open: a day read from the text may be out of date (AIV-P1-775). */}
                {props.closeDay && (
                  <span className="text-meta text-text-2">{tDays('closesOn', { day: dayAsDate(props.closeDay) })}</span>
                )}
                <PastCloseNote id={id('close-past')} day={props.closeDay} />
              </div>
            )}
            {/* Hidden, not removed: Save posts the fields and Draft reads them while they are collapsed. */}
            <div id={id('paste')} hidden={collapsed} className="flex flex-col gap-3">
              <JobDescriptionBox
                id={id('description')}
                name="description"
                defaultValue={state.values.description}
                placeholder={descriptionPlaceholder(labels.placeholderIntro, chosen?.starters ?? [])}
                maxLength={DESCRIPTION_MAX}
                describedBy={id('description-hint')}
                error={props.descriptionMissing ? labels.errors.description : null}
                labels={{ label: labels.description, ...labels.paste }}
                message={props.fileMessage}
                reading={props.reading}
                onFile={props.onFile}
              />
              <p id={id('description-hint')} className="text-meta text-text-2">
                {labels.descriptionHint}
              </p>
              <Notes labels={labels.paste} defaultValue={state.values.notes} />
            </div>
            <div id={id('fields')} hidden={collapsed || !showFields} className="flex flex-col gap-3">
              {props.detailsNotice && <output className="block text-body text-text">{props.detailsNotice}</output>}
              <Label htmlFor={id('title')}>{labels.title}</Label>
              <Input
                id={id('title')}
                name="title"
                maxLength={TEXT_MAX}
                defaultValue={state.values.title}
                onChange={(e) => props.onTitleChange(e.target.value)}
                aria-required="true"
                aria-invalid={errors.title || undefined}
                aria-describedby={errors.title ? id('title-error') : undefined}
              />
              {errors.title && (
                <p id={id('title-error')} role="alert" className="text-meta font-bold text-err-text">
                  {labels.errors.title}
                </p>
              )}

              <Label htmlFor={id('type')}>{labels.jobType}</Label>
              <Select
                id={id('type')}
                name="jobType"
                value={jobType}
                onChange={(e) => props.onJobTypeChange(e.target.value)}
                aria-required="true"
                aria-invalid={errors.jobType || undefined}
                aria-describedby={`${id('type-hint')} ${id('type-coverage')}${errors.jobType ? ` ${id('type-error')}` : ''}`}
              >
                <option value="" disabled>
                  {labels.chooseJobType}
                </option>
                {roles.groups.map(({ family, roles: inFamily }) => (
                  <optgroup key={family} label={family}>
                    {inFamily.map(({ value, optionLabel }) => (
                      <option key={value} value={value}>
                        {optionLabel}
                      </option>
                    ))}
                  </optgroup>
                ))}
                {roles.unplaced.map(({ value, optionLabel }) => (
                  <option key={value} value={value}>
                    {optionLabel}
                  </option>
                ))}
              </Select>
              <p id={id('type-hint')} className="text-meta text-text-2">
                {labels.jobTypeHint}
                {chosen?.evidence && ` ${labels.evidence} ${chosen.evidence}`}
              </p>
              <p id={id('type-coverage')} className="text-meta text-text-2">
                {labels.jobTypeCoverage}
              </p>
              {errors.jobType && (
                <p id={id('type-error')} role="alert" className="text-meta font-bold text-err-text">
                  {labels.errors.jobType}
                </p>
              )}

              <Label htmlFor={id('track')}>
                {labels.seniorityTrack}
                {optional}
              </Label>
              <Select
                id={id('track')}
                name="seniorityTrack"
                value={props.seniorityTrack}
                onChange={(e) => props.onSeniorityTrackChange(e.target.value)}
                aria-describedby={id('track-hint')}
              >
                <option value="">{labels.seniorityNotSet}</option>
                {props.seniority.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
              <p id={id('track-hint')} className="text-meta text-text-2">
                {labels.seniorityHint}
              </p>
              {track && (
                <>
                  <Label htmlFor={id('level')}>{labels.seniorityLevel}</Label>
                  <Select
                    id={id('level')}
                    name="seniorityLevel"
                    value={props.seniorityLevel}
                    onChange={(e) => props.onSeniorityLevelChange(e.target.value)}
                    aria-required="true"
                    aria-invalid={errors.seniority || undefined}
                    aria-describedby={errors.seniority ? id('level-error') : undefined}
                  >
                    <option value="" disabled>
                      {labels.chooseLevel}
                    </option>
                    {track.levels.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                  {errors.seniority && (
                    <p id={id('level-error')} role="alert" className="text-meta font-bold text-err-text">
                      {labels.errors.seniority}
                    </p>
                  )}
                </>
              )}

              {props.clients ? (
                <>
                  <Label htmlFor={id('client')}>{labels.client}</Label>
                  <Select id={id('client')} name="clientId" defaultValue={state.values.clientId}>
                    <option value="">{labels.ourTeam}</option>
                    {props.clients.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </>
              ) : null}
              {/* A department is stated by an agency's client too (AIV-P1-687). */}
              <Label htmlFor={id('team')}>
                {props.clients ? labels.department : labels.team}
                {optional}
              </Label>
              <Input id={id('team')} name="team" maxLength={TEXT_MAX} defaultValue={state.values.team} />

              <Label htmlFor={id('location')}>
                {labels.location}
                {optional}
              </Label>
              <Input id={id('location')} name="location" maxLength={TEXT_MAX} defaultValue={state.values.location} />

              <Label htmlFor={id('work-mode')}>
                {labels.paste.workMode}
                {optional}
              </Label>
              <Select id={id('work-mode')} name="workMode" defaultValue={state.values.workMode}>
                <option value="">{labels.paste.workModeNotStated}</option>
                {WORK_PATTERNS.map((mode) => (
                  <option key={mode} value={mode}>
                    {labels.paste.workModes[mode]}
                  </option>
                ))}
              </Select>

              <CloseDayField defaultValue={state.values.applicationsCloseOn} optional={optional} />

              <JobFactsFields values={state.values} invalid={errors.facts} salaryNotRead={props.salaryNotRead} />

              {props.hiringOwners.length ? (
                <>
                  <Label htmlFor={id('owner')}>
                    {labels.hiringOwner}
                    {optional}
                  </Label>
                  <Select id={id('owner')} name="hiringOwnerUserId" defaultValue={state.values.hiringOwnerUserId}>
                    <option value="">{labels.notChosen}</option>
                    {props.hiringOwners.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </>
              ) : (
                <div className="flex flex-col gap-1">
                  <p className="text-meta font-bold text-text">
                    {labels.hiringOwner}
                    {optional}
                  </p>
                  <p className="text-body text-text-2">
                    {labels.noHiringOwner} {labels.inviteAfterSave}
                  </p>
                </div>
              )}
            </div>

            {/* Outside the collapsing fields: a new draft is one Tab from the summary. */}
            {!props.drafted && (
              <p id={id('draft-help')} className="mt-3 text-body text-text-2">
                {props.draftHelp}
              </p>
            )}
            <div className={collapsed ? 'flex flex-wrap gap-2' : 'mt-3 flex flex-wrap gap-2'}>
              <Button
                type="submit"
                variant={props.drafted ? 'secondary' : 'primary'}
                disabled={props.drafting}
                aria-describedby={props.drafted ? undefined : id('draft-help')}
              >
                {props.drafting ? labels.drafting : labels.submit}
              </Button>
            </div>
            {props.draftFailure && !props.drafting && (
              <p role="alert" ref={intoView} className="mt-2 text-body font-bold text-text">
                {props.draftFailure}
              </p>
            )}
            {/* Always there, so a screen reader hears it when drafting starts (AIV-P1-775). */}
            <output className="block text-meta text-text-2">{props.drafting && labels.draftingTime}</output>
          </form>
        </Card>
        {props.drafted && props.summary}
        <div
          className={
            twoColumns
              ? 'grid items-start gap-6 min-[1101px]:grid-cols-[minmax(0,46fr)_minmax(0,54fr)]'
              : 'flex flex-col gap-4'
          }
        >
          {/* It stays in view while the list scrolls, and scrolls itself when it is taller than the window. */}
          <div
            className={
              twoColumns
                ? 'min-w-0 min-[1101px]:sticky min-[1101px]:top-[calc(var(--sticky-offset)+1rem)] min-[1101px]:max-h-[calc(100dvh-var(--shell-top,0px)-var(--sticky-offset)-2rem)] min-[1101px]:overflow-y-auto'
                : 'contents'
            }
          >
            {props.descriptionMap}
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            {props.draftSection}
            {/* The page's bottom bar (AIV-P1-761): Cancel, "Save draft" (it keeps an unfinished job, so it is not the
                main save) and Save. Save only once there is a draft to save (AIV-P1-165): until then "Draft competencies"
                is the one primary. The submit names its form, so it works from the bar. */}
            {(props.dirty || props.drafted) && (
              <FormFooter
                unsaved={props.dirty && !props.draftSaved ? labels.unsaved : undefined}
                cancel={
                  <Button variant="ghost" onClick={props.onCancel}>
                    {labels.cancel}
                  </Button>
                }
                secondary={
                  <>
                    {/* Beside the button that did it, and always there to be announced (AIV-P1-775). */}
                    <div
                      aria-live="polite"
                      className={props.draftSaved || props.draftNotKept ? 'max-w-80 text-meta text-text-2' : 'sr-only'}
                    >
                      {props.draftSaved ? labels.draftSaved : props.draftNotKept && labels.draftNotKept}
                    </div>
                    <Button onClick={props.onSaveDraft} disabled={pending}>
                      {labels.saveDraft}
                    </Button>
                  </>
                }
                main={
                  props.drafted && (
                    <Button type="submit" id={id('save')} form={id('form')} variant="primary" disabled={pending}>
                      {pending ? labels.submitting : labels.save}
                    </Button>
                  )
                }
              />
            )}
          </div>
        </div>
      </div>
      <PreviewConfirmCard
        open={props.replacing !== null}
        onOpenChange={(open) => !open && props.onCancelRedraft()}
        title={labels.redraft.title}
        confirmLabel={labels.redraft.confirm}
        pendingLabel={labels.drafting}
        cancelLabel={labels.redraft.cancel}
        errorMessage={labels.errors.saveFailed}
        closeLabel={labels.close}
        onConfirm={props.onConfirmRedraft}
        onCancel={props.onCancelRedraft}
      >
        <p>{labels.redraft.body}</p>
        <ul className="mt-2 list-disc ps-5">
          {props.replacing?.map((name, i) => (
            <li key={i}>{name || labels.redraft.unnamed}</li>
          ))}
        </ul>
      </PreviewConfirmCard>
      <Dialog
        open={props.discardOpen}
        onOpenChange={props.onDiscardOpenChange}
        title={labels.discardTitle}
        description={labels.discardBody}
        closeLabel={labels.close}
      >
        <DialogFooter
          cancel={
            <DialogClose asChild>
              <Button>{labels.keepEditing}</Button>
            </DialogClose>
          }
          main={<Button onClick={props.onDiscard}>{labels.discard}</Button>}
        />
      </Dialog>
      <Dialog
        open={props.leaving}
        onOpenChange={(open) => !open && props.onStay()}
        title={labels.leaveTitle}
        description={labels.leaveBody}
        closeLabel={labels.close}
      >
        {/* Stay first, so it takes the focus: leaving loses what was typed. */}
        <DialogFooter
          cancel={<Button onClick={props.onStay}>{labels.stay}</Button>}
          main={<Button onClick={props.onLeave}>{labels.leave}</Button>}
        />
      </Dialog>
    </>
  );
}
