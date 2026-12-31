import { useTranslations } from '@credalent/i18n/react';
import {
  ButtonRow,
  Avatar,
  Button,
  buttonClassName,
  Card,
  Checkbox,
  Chip,
  Empty,
  Field,
  Input,
  PreviewConfirmCard,
  Select,
  SuccessBanner,
  Tile,
} from '@credalent/ui';
import { FileCheck, Pencil, UserPlus, UsersRound } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { GROUP_NAME_MAX, mayLead, type GroupCard, type GroupsView } from '../domain/groups.ts';
import type { Option } from '../domain/members.ts';

/*
 * "Groups", from docs/01-design/artboards/R-Groups.dc.html (11.5, AIV-P2-216). Deviations:
 * - "Make the group", "Save group", "Add to the group" and "Delete group" open the shared preview card first, which
 *   names who will see less or more (the ticket's "The effect is said first"); the artboard saves in place.
 * - "Edit" and "Add someone" open a form at the top, where "New group" opens; the artboard draws neither form. "Add
 *   someone" offers a colleague, and a link to "Add people" for someone new: the artboard links there at once.
 * - An in-house team chooses jobs, not clients ("Which jobs?"): only an agency has clients.
 * - "Which clients?" lists only the ones no group holds: each is in one group at most (ADR-029 point 11).
 * - A card shows up to 5 avatars, decorative, and every name in the line under them, as an avatar alone names nobody.
 * - The sidebar marks "Settings", where the page lives; the other two tabs are under "Team".
 * - A leader sees their own group with "Add someone" only: no "New group", no "Edit".
 * - "Both work from the same evidence", not "the same proof" (DESIGN.md words).
 * - The groups are cards and not a table, as drawn, also past ten of them.
 */
export function Groups({ view }: { view: GroupsView }) {
  const t = useTranslations('members.groups');
  const { panel, groups } = view;
  return (
    <section id={GROUPS_ID} aria-label={t('title')} tabIndex={-1} className="flex flex-col gap-5 outline-none">
      <SuccessBanner>{view.done && t('saved')}</SuccessBanner>
      {/* Keyed, so another group's form never keeps the first one's focus or ticks. */}
      {panel?.kind === 'add' ? (
        <AddSomeone key={`add-${panel.group.id}`} view={view} group={panel.group} />
      ) : (
        panel && <GroupForm key={panel.kind === 'edit' ? panel.group.id : 'new'} view={view} />
      )}
      {groups.length === 0 ? (
        <Empty
          level={2}
          tile={
            <Tile>
              <UsersRound aria-hidden="true" className="size-5" />
            </Tile>
          }
          title={t('empty')}
          action={
            !panel && (
              <Button variant="primary" onClick={() => view.onPanel({ kind: 'new' })}>
                {t('new')}
              </Button>
            )
          }
        >
          {t('emptyWhy')}
        </Empty>
      ) : (
        <ul aria-label={t('list')} className="grid gap-5 lg:grid-cols-2">
          {groups.map((group) => (
            <GroupItem key={group.id} group={group} view={view} />
          ))}
        </ul>
      )}
      <ul className="grid gap-5 lg:grid-cols-3">
        {NOTES.map(({ note, Icon }) => (
          <Card key={note} as="li" contentClassName="flex flex-col gap-3">
            <Tile>
              <Icon aria-hidden="true" className="size-5" />
            </Tile>
            <h2 className="text-card font-bold text-text">{t(`notes.${note}.title`)}</h2>
            <p className="text-body text-text-2">{t(`notes.${note}.body`)}</p>
          </Card>
        ))}
      </ul>
      <GroupPreview view={view} />
    </section>
  );
}

const NOTES = [
  { note: 'own', Icon: UsersRound },
  { note: 'leader', Icon: UserPlus },
  { note: 'record', Icon: FileCheck },
] as const;

const GROUPS_ID = 'groups';
const AVATARS = 5;
const JOBS = 2;

function GroupItem({ group, view }: { group: GroupCard; view: GroupsView }) {
  const t = useTranslations('members.groups');
  const tm = useTranslations('members');
  const named = (person: Option) => person.label || tm('unknownMember');
  const more = group.jobs.length - JOBS;
  const titles = group.jobs.slice(0, JOBS).join(', ');
  return (
    <Card as="li" contentClassName="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-section wrap-anywhere text-text">{group.name}</h2>
          <p className="text-meta text-text-2">
            {group.leader ? t('ledBy', { name: named(group.leader) }) : t('noLeader')}
          </p>
        </div>
        {view.manages && (
          <Button
            size="compact"
            aria-label={t('editNamed', { group: group.name })}
            onClick={() => view.onPanel({ kind: 'edit', groupId: group.id })}
          >
            <Pencil aria-hidden="true" className="size-4" />
            {t('edit')}
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="flex -space-x-2 rtl:space-x-reverse">
            {group.people.slice(0, AVATARS).map((person) => (
              <Avatar key={person.value} name={person.label} className="ring-2 ring-surface" />
            ))}
          </span>
          <span className="text-body text-text">{t.rich('people', { count: group.people.length, b: bold })}</span>
          <Button
            size="compact"
            className="ms-auto"
            aria-label={t('addNamed', { group: group.name })}
            onClick={() => view.onPanel({ kind: 'add', groupId: group.id })}
          >
            <UserPlus aria-hidden="true" className="size-4" />
            {t('add')}
          </Button>
        </div>
        <p className="text-meta wrap-anywhere text-text-2">{group.people.map(named).join(', ')}</p>
      </div>
      {view.agency && group.targets.length > 0 && (
        <ul aria-label={t('clients')} className="flex flex-wrap gap-2">
          {group.targets.map((client) => (
            <li key={client.value}>
              <Chip tone="neutral">{client.label}</Chip>
            </li>
          ))}
        </ul>
      )}
      <p className="text-body text-text-2">
        <b className="text-text">{t('openJobs', { count: group.jobs.length })}</b>{' '}
        {more > 0 ? t('jobsMore', { jobs: titles, more }) : titles}
      </p>
    </Card>
  );
}

const bold = (chunks: ReactNode) => <b>{chunks}</b>;

function FormButtons({ view, save }: { view: GroupsView; save: string }) {
  const tf = useTranslations('forms');
  return (
    <ButtonRow
      cancel={
        <Button variant="ghost" onClick={() => view.onPanel(null)}>
          {tf('cancel')}
        </Button>
      }
      main={
        <Button type="submit" variant="primary">
          {save}
        </Button>
      }
    />
  );
}

const toggled = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((each) => each !== id));
// Module-level, so it runs once, as the form opens: the focus follows the press that opened it.
const takeFocus = (form: HTMLFormElement | null) => {
  form?.querySelector<HTMLElement>('input, button')?.focus();
  // The button that opened it may be gone ("New group"), so closing leaves the focus on the groups, not on the page.
  return () => document.getElementById(GROUPS_ID)?.focus();
};

/** "New group" and "Edit": the name, the leader, who stays and the clients or jobs. */
function GroupForm({ view }: { view: GroupsView }) {
  const t = useTranslations('members.groups');
  const tm = useTranslations('members');
  const { draft, onDraft, missing, panel, people, free } = view;
  const group = panel?.kind === 'edit' ? panel.group : null;
  const leaders = people.filter(mayLead);
  const targets = [...(group?.targets ?? []), ...free];
  return (
    <Card as="section" title={group ? t('editNamed', { group: group.name }) : t('new')} level={2}>
      <form
        ref={takeFocus}
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          view.onPreview('save');
        }}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t('name')} error={missing.name && t('nameMissing')}>
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                maxLength={GROUP_NAME_MAX}
                placeholder={t('nameExample')}
                value={draft.name}
                onChange={(event) => onDraft({ name: event.target.value })}
              />
            )}
          </Field>
          <Field label={t('leader')} error={missing.leader && t('leaderMissing')}>
            {(control) => (
              <Select
                {...control}
                value={draft.leaderId}
                onChange={(event) => onDraft({ leaderId: event.target.value })}
              >
                <option value="">{t('choose')}</option>
                {leaders.map((person) => (
                  <option key={person.value} value={person.value}>
                    {person.label || tm('unknownMember')}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        {group && (
          <fieldset className="flex flex-col">
            <legend className="mb-1 text-meta font-bold text-text">{t('peopleIn')}</legend>
            {group.people.map((person) => (
              <Checkbox
                key={person.value}
                // The leader stays in the group: choose another one first.
                disabled={person.value === draft.leaderId}
                checked={person.value === draft.leaderId || draft.people.includes(person.value)}
                onChange={(event) => onDraft({ people: toggled(draft.people, person.value, event.target.checked) })}
                label={person.label || tm('unknownMember')}
              />
            ))}
          </fieldset>
        )}
        <fieldset className="flex flex-col">
          <legend className="mb-1 text-meta font-bold text-text">
            {t(view.agency ? 'whichClients' : 'whichJobs')}
          </legend>
          {targets.map((target) => (
            <Checkbox
              key={target.value}
              checked={draft.targets.includes(target.value)}
              onChange={(event) => onDraft({ targets: toggled(draft.targets, target.value, event.target.checked) })}
              label={target.label}
            />
          ))}
          {targets.length === 0 && (
            <p className="text-meta text-text-2">
              {t(
                view.noTargets
                  ? view.agency
                    ? 'noClientsYet'
                    : 'noJobsYet'
                  : view.agency
                    ? 'noFreeClients'
                    : 'noFreeJobs',
              )}
            </p>
          )}
        </fieldset>
        <div className="flex flex-wrap justify-between gap-3">
          {group && <Button onClick={() => view.onPreview('delete')}>{t('delete')}</Button>}
          <div className="ms-auto">
            <FormButtons view={view} save={t(group ? 'save' : 'make')} />
          </div>
        </div>
      </form>
    </Card>
  );
}

/** "Add someone": a colleague who is not in the group, or the way to "Add people" for someone new. */
function AddSomeone({ view, group }: { view: GroupsView; group: GroupCard }) {
  const t = useTranslations('members.groups');
  const tm = useTranslations('members');
  const others = view.people.filter((person) => !group.people.some((each) => each.value === person.value));
  return (
    <Card as="section" title={t('addNamed', { group: group.name })} level={2}>
      <form
        ref={takeFocus}
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          view.onPreview('save');
        }}
      >
        <Field label={t('colleague')} help={t('colleagueHelp')}>
          {(control) => (
            <Select {...control} value={view.picked} onChange={(event) => view.onPicked(event.target.value)}>
              <option value="">{t('choose')}</option>
              {others.map((person) => (
                <option key={person.value} value={person.value}>
                  {`${person.label || tm('unknownMember')}, ${tm(`roles.${person.role}`)}`}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={`/app/settings/members/new?group=${group.id}` as Route} className={buttonClassName('secondary')}>
            {t('invite')}
          </Link>
          <FormButtons view={view} save={t('addSave')} />
        </div>
      </form>
    </Card>
  );
}

const noop = () => {};

/** The one preview of the page: who will see less or more, and which clients or jobs move, before anything is saved. */
function GroupPreview({ view }: { view: GroupsView }) {
  const t = useTranslations('members.groups');
  const tm = useTranslations('members');
  const { panel, preview, draft } = view;
  const kind = preview === 'delete' ? 'delete' : (panel?.kind ?? 'new');
  const group = panel && panel.kind !== 'new' ? panel.group.name : draft.name.trim();
  const buttons = { new: t('make'), edit: t('save'), add: t('addSave'), delete: t('delete') };
  const line = (what: 'added' | 'removed') => {
    const key = `${what}${view.agency ? 'Clients' : 'Jobs'}` as const;
    return view[what].length > 0 && <p className="text-text">{t(key, { names: view[what].join(', ') })}</p>;
  };
  return (
    <PreviewConfirmCard
      title={t(`confirm.${kind}`, { group })}
      open={preview !== null}
      onOpenChange={(next) => !next && view.onPreview(null)}
      closeLabel={tm('actions.close')}
      confirmLabel={buttons[kind]}
      pendingLabel={t('saving')}
      cancelLabel={tm('actions.cancel')}
      errorMessage={t('errors.failed')}
      consequence={t(kind === 'delete' ? 'deleteConsequence' : 'consequence')}
      onConfirm={view.onConfirm}
      onCancel={noop}
      onCloseAutoFocus={(event) => {
        const groups = document.getElementById(GROUPS_ID);
        // Saved: the form that opened the preview is gone too.
        if (groups?.querySelector('form')) return;
        event.preventDefault();
        groups?.focus();
      }}
    >
      <div className="flex flex-col gap-3">
        {view.effects.length > 0 && (
          <ul aria-label={t('whoSees')} className="flex flex-col gap-2">
            {view.effects.map(({ person, effect }, i) => (
              <li key={i} className="text-text">
                <b>{person || tm('unknownMember')}</b> {t(`effects.${effect}`)}
              </li>
            ))}
          </ul>
        )}
        {line('added')}
        {line('removed')}
        {kind === 'new' && view.added.length === 0 && <p className="text-text">{t('nothingHeld')}</p>}
        {view.error && (
          <p role="alert" className="text-err-text">
            {t(`errors.${view.error}`)}
          </p>
        )}
      </div>
    </PreviewConfirmCard>
  );
}
