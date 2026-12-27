'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, DataTable, type DataTableColumn } from '@credalent/ui';
import { Check, Minus, User } from 'lucide-react';
import { TEAM_ROLES, type RoleCard, type RoleMark, type RoleTableRow } from '../domain/members.ts';

/*
 * What each role can do, from docs/01-design/artboards/R-Roles.dc.html (11.6, AIV-P2-208). Deviations:
 * - The table shows what the server allows, so two cells differ from the artboard on purpose (ADR-029 point 9):
 *   recruiters approve scoring guides and decide who goes forward. A hiring owner's "Decide who goes forward" is
 *   empty: the code lets the owner, admins and recruiters record decisions (`decision.record`, #677), and the hiring
 *   owner reviews them. Their card says so, not the artboard's "Decides for one or more jobs."
 * - Each mark carries its word: "Yes" beside its tick, "No" as the dash's accessible text, with the legend above
 *   (status never by colour or shape alone, AGENTS.md 4).
 * - One table with no pager, as the artboard draws it: the rows are read against each other.
 * - With no owner yet (ADR-029 point 10, release 1) the Owner card says "Nobody yet".
 * - A recruiter, who may not list invitations, sees how many people hold a role but not how many are invited, and no
 *   "People" tab, "Add people" or hand-over card.
 * - No "Groups" tab (AIV-P2-216).
 * - "Add CVs and request evidence" and "See scores and evidence", where the artboard says "ask for proof" and "proof":
 *   the copy lint keeps one wording for each.
 * - The Owner card has no blue border: the shared Card has no such tone, and nothing here is selected.
 * - The legend above the table and the "What they can do" column heading are not on the artboard.
 */

const marks: Record<RoleMark, typeof Check> = { yes: Check, own: User, no: Minus };
const tones: Record<RoleMark, string> = { yes: 'text-ok-text', own: 'text-text', no: 'text-text-2' };

function Mark({ mark, words }: { mark: RoleMark; words?: boolean }) {
  const t = useTranslations('members.rolesPage.marks');
  const Icon = marks[mark];
  return (
    <span className={`inline-flex items-center gap-1.5 ${tones[mark]}`}>
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className={words || mark !== 'no' ? undefined : 'sr-only'}>{t(mark)}</span>
    </span>
  );
}

function RowName({ row }: { row: RoleTableRow }) {
  return <b className="text-text">{useTranslations('members.rolesPage.rows')(row.id)}</b>;
}

function GroupName({ row }: { row: RoleTableRow }) {
  return useTranslations('members.rolesPage.groups')(row.group);
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const nameColumn = { id: 'action', cell: (row: RoleTableRow) => <RowName row={row} /> };
const roleColumns = TEAM_ROLES.map((role) => ({
  id: role,
  nowrap: true,
  cell: (row: RoleTableRow) => <Mark mark={row.marks[role]} />,
}));
const group = { key: (row: RoleTableRow) => row.group, heading: (row: RoleTableRow) => <GroupName row={row} /> };

/** The five roles with how many hold each, then every right against every role, as the permission map has it. */
export function TeamRoles({ cards, table }: { cards: RoleCard[]; table: RoleTableRow[] }) {
  const t = useTranslations('members');
  const columns: DataTableColumn<RoleTableRow>[] = [
    { ...nameColumn, header: t('rolesPage.action') },
    ...roleColumns.map((column) => ({ ...column, header: t(`roles.${column.id}`) })),
  ];
  return (
    <div className="flex flex-col gap-6">
      <ul aria-label={t('rolesPage.cardsLabel')} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map(({ role, people, invited, usesPlace }) => (
          <Card
            key={role}
            as="li"
            title={t(`roles.${role}`)}
            level={2}
            className={role === 'owner' ? 'border-brand' : undefined}
          >
            <p className="text-body text-text-2">{t(`rolesPage.does.${role}`)}</p>
            <p className="mt-3 text-label font-bold text-text">
              {invited
                ? t('rolesPage.withInvited', { people: t('rolesPage.people', { people }), invited })
                : t('rolesPage.people', { people })}
            </p>
            <p className="text-meta text-text-2">{t(usesPlace ? 'rolesPage.usesPlace' : 'rolesPage.free')}</p>
          </Card>
        ))}
      </ul>
      <section aria-labelledby="team-roles-table" className="flex flex-col gap-3">
        <h2 id="team-roles-table" className="font-display text-section text-text">
          {t('rolesPage.sideBySide')}
        </h2>
        <ul aria-label={t('rolesPage.legendLabel')} className="flex flex-wrap gap-x-6 gap-y-2 text-body">
          {(['yes', 'own', 'no'] as const).map((mark) => (
            <li key={mark}>
              <Mark mark={mark} words />
            </li>
          ))}
        </ul>
        <DataTable
          caption={t('rolesPage.sideBySide')}
          columns={columns}
          rows={table}
          getRowId={(row) => row.id}
          group={group}
          emptyMessage=""
        />
      </section>
    </div>
  );
}
