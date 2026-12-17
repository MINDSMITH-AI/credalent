// AIV-P1-507 (R-JobNew): the shared Steps, and "The job" beside the competencies as two cards. Not ported, each its own
// ticket: the assistant strip (Ask Credalent is not wired here), the "Drop the job description" zone (reading a PDF or
// Word file is not built), and a page-header "Continue to approval" (the save stays below the competencies).
// Deviations from the RoleNew artboard:
// - Copy follows the plain-words pass (AIV-P1-165 §15: "scoring guide", competencies explained), not the artboard's terms.
// - Re-drafting over edited competencies first shows the shared preview-confirm card listing what will be replaced
//   (AIV-P2-064, AGENTS.md 1.5).
// - Once there is a draft, "1. The job" collapses to one line (title and job type) with "Edit job details", so the
//   competencies lead; the artboard keeps the fields open (AIV-P1-165, #677 section 2).
// - The steps read Describe, Draft, Review, Approve (AIV-P1-382), in every workspace: the artboard's long step names and
//   "Hiring owner approves" are prose; who approves is said under the hiring owner field.
// - The help before drafting sits above "Draft competencies", and "Discard" is drawn only once something was typed.
// - "Save job and rubric" is drawn only once there is a draft to save; the artboard draws it from the start (#677).
// - The job type follows the title until the recruiter picks one; the artboard starts from a fixed job type (#677).
// - "Save draft" keeps the half-made job in this browser tab only, until it is closed (the AIV-P1-481 keep, sessionStorage): no job record, nothing assessed;
//   it is drawn once something was typed, and a plain line says where it is kept.
// - "We restored what you typed." with "Start again", and "Leave without saving?", are not on the artboard: they keep a
//   half-made job through a refresh or a click away (AIV-P1-481).
// - AIV-P1-556: the job type list groups each job type (a role) under its family, and "Seniority track" then
//   "Seniority" follow it; no artboard draws them yet (ArchIntelligence board 8 names them only).
// - AIV-P1-154: a line under "Job type" says which job types the pilot covers; the artboard has no such line.
import type { ReactNode } from 'react';
import {
  Button,
  Card,
  Dialog,
  DialogClose,
  DialogFooter,
  Input,
  Label,
  PreviewConfirmCard,
  Select,
  Steps,
  Textarea,
} from '@credalent/ui';
import {
  byFamily,
  DESCRIPTION_MAX,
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
  stepList: readonly [string, string, string, string];
  jobType: string;
  jobTypeHint: string;
  /** AIV-P1-154: says the pilot covers only the listed job types. */
  jobTypeCoverage: string;
  chooseJobType: string;
  evidence: string;
  title: string;
  description: string;
  descriptionHint: string;
  placeholderIntro: string;
  team: string;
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
  leaveTitle: string;
  leaveBody: string;
  stay: string;
  leave: string;
  errors: {
    title: string;
    jobType: string;
    seniority: string;
    failed: string;
    saveFailed: string;
    saveForbidden: string;
  };
  redraft: { title: string; body: string; confirm: string; cancel: string; unnamed: string };
};

type Option = { value: string; label: string };

type NewJobFormProps = {
  state: NewJobState;
  /** What drafting does, above "Draft competencies" until there is a draft (AIV-P1-382). */
  draftHelp: string;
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
  jobType: string;
  onJobTypeChange: (jobType: string) => void;
  /** The chosen seniority track, '' for "not set" (AIV-P1-556); its levels are the only ones offered. */
  seniorityTrack: string;
  onSeniorityTrackChange: (track: string) => void;
  /** The two tracks with their levels, in ladder order, as the page words them. */
  seniority: readonly (Option & { levels: readonly Option[] })[];
  onInput: (form: HTMLFormElement) => void;
  /** The draft this tab kept was restored after a refresh (AIV-P1-481); "Start again" empties the page. */
  restored: boolean;
  onStartAgain: () => void;
  /** "Save draft": keeps the half-made job in this browser tab (sessionStorage); creates no job (AIV-P1-507). */
  onSaveDraft: () => void;
  draftSaved: boolean;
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

/** Add a job, step 1 "Job and description" (RoleNew artboard, AIV-P1-007). */
export function NewJobForm(props: NewJobFormProps) {
  const { state, errors, labels, jobType, pending } = props;
  const chosen = props.jobTypes.find((t) => t.value === jobType);
  const roles = byFamily(props.jobTypes);
  const track = props.seniority.find((t) => t.value === props.seniorityTrack);
  const optional = <span className="ms-1 font-normal text-text-2">{labels.optional}</span>;
  // A field to fix is never hidden: the fields open again with their error.
  const collapsed = props.drafted && !props.detailsOpen && !errors.title && !errors.jobType && !errors.seniority;
  return (
    <>
      <Steps label={labels.steps} steps={labels.stepList} current={props.drafted ? 1 : 0} doneLabel={labels.stepDone} />
      {state.error && (
        <p role="alert" className="text-body text-text">
          {labels.errors[state.error]}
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
      {/* R-JobNew: "The job" beside the competencies, each a card. */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(300px,1fr)_minmax(380px,1.76fr)]">
        <Card as="section" aria-labelledby={id('the-job')} contentClassName="flex flex-col gap-3">
          <h2 id={id('the-job')} className="font-display text-section text-text">
            {labels.theJob}
          </h2>
          {/* Keyed on the result, so a refused submit shows the fields again with what was typed. */}
          <form
            id={id('form')}
            key={JSON.stringify(state)}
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
            className="flex flex-col gap-3"
          >
            <input type="hidden" name="rubric" value={props.rubric} />
            <input type="hidden" name="skills" value={props.skills} />
            {props.drafted && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p tabIndex={-1} ref={focusOnMount} className="text-body font-bold text-text">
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
              </div>
            )}
            {/* Hidden, not removed: Save posts the fields and Draft reads them while they are collapsed. */}
            <div id={id('fields')} hidden={collapsed} className="flex flex-col gap-3">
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
                    // A new track starts with no level: a level of the other track is never kept.
                    key={track.value}
                    id={id('level')}
                    name="seniorityLevel"
                    defaultValue={track.value === state.values.seniorityTrack ? state.values.seniorityLevel : ''}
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

              <Label htmlFor={id('description')}>{labels.description}</Label>
              <Textarea
                id={id('description')}
                name="description"
                rows={8}
                maxLength={DESCRIPTION_MAX}
                defaultValue={state.values.description}
                placeholder={descriptionPlaceholder(labels.placeholderIntro, chosen?.starters ?? [])}
                aria-describedby={id('description-hint')}
              />
              <p id={id('description-hint')} className="text-meta text-text-2">
                {labels.descriptionHint}
              </p>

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
              ) : (
                <>
                  <Label htmlFor={id('team')}>
                    {labels.team}
                    {optional}
                  </Label>
                  <Input id={id('team')} name="team" maxLength={TEXT_MAX} defaultValue={state.values.team} />
                </>
              )}

              <Label htmlFor={id('location')}>
                {labels.location}
                {optional}
              </Label>
              <Input id={id('location')} name="location" maxLength={TEXT_MAX} defaultValue={state.values.location} />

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
          </form>
        </Card>
        <div className="flex flex-col gap-4">
          {props.draftSection}
          <div className="flex flex-wrap gap-2">
            {/* Only once there is a draft to save (AIV-P1-165): until then "Draft competencies" is the one primary. */}
            {props.drafted && (
              <Button type="submit" id={id('save')} form={id('form')} variant="primary" disabled={pending}>
                {pending ? labels.submitting : labels.save}
              </Button>
            )}
            {(props.dirty || props.drafted) && (
              <Button onClick={props.onSaveDraft} disabled={pending}>
                {labels.saveDraft}
              </Button>
            )}
            {(props.dirty || props.drafted) && <Button onClick={props.onCancel}>{labels.cancel}</Button>}
          </div>
          <div aria-live="polite">
            {props.draftSaved && <p className="text-meta text-text-2">{labels.draftSaved}</p>}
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
        <DialogFooter>
          <DialogClose asChild>
            <Button>{labels.keepEditing}</Button>
          </DialogClose>
          <Button onClick={props.onDiscard}>{labels.discard}</Button>
        </DialogFooter>
      </Dialog>
      <Dialog
        open={props.leaving}
        onOpenChange={(open) => !open && props.onStay()}
        title={labels.leaveTitle}
        description={labels.leaveBody}
        closeLabel={labels.close}
      >
        {/* Stay first, so it takes the focus: leaving loses what was typed. */}
        <DialogFooter>
          <Button onClick={props.onStay}>{labels.stay}</Button>
          <Button onClick={props.onLeave}>{labels.leave}</Button>
        </DialogFooter>
      </Dialog>
    </>
  );
}
