'use client';

import type { OperatorAction, OperatorRole } from '@credalent/ops';
import { OPERATOR_ROLES } from '@credalent/ops';
import { useTranslations } from '@credalent/i18n/react';
import { Card, DataTable, type DataTableColumn } from '@credalent/ui';
import { Check, Minus, Users } from 'lucide-react';
import { ROLE_TABLE, type RoleCell } from '../domain/team.ts';

/*
 * What each operator role can do, from docs/01-design/artboards/A-Roles.dc.html (9.4, AIV-P2-201). Deviations:
 * - No "A new role · Start from one of these" card: a role cannot be built from the console (ADR-029 Consequences).
 * - The table has every row of the permission map, in its order, so more rows than the artboard's 16 and without its
 *   four group headings ("Customers", "Messages and help", "Quality", "Credalent itself"): the table is generated from
 *   the map, and grouping would be a second copy of it.
 * - Each mark carries its word: "Yes" beside its tick, and the other two as the mark's accessible text, with the
 *   legend above (status never by colour or shape alone, AGENTS.md 4).
 * - One table with no pager, as the artboard draws it: the rows are read against each other (the artboard wins over
 *   "10 rows a page", AGENTS.md 4).
 * - A role card names who holds it in words, not initials in circles: a name reads without a tooltip.
 * - "Support asks the workspace, gets 24 hours, read-only, and every page is logged." says "read-only on its setup":
 *   support access (ADR-030) reads a workspace's setup and never a candidate.
 */

type Row = (typeof ROLE_TABLE)[number];

const marks: Record<RoleCell, typeof Check> = { yes: Check, second_person: Users, no: Minus };
const tones: Record<RoleCell, string> = { yes: 'text-ok-text', second_person: 'text-text', no: 'text-text-2' };

function Mark({ cell, words }: { cell: RoleCell; words?: boolean }) {
  const t = useTranslations('ops.team.rolesPage');
  const Icon = marks[cell];
  return (
    <span className={`inline-flex items-center gap-1.5 ${tones[cell]}`}>
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className={words || cell === 'yes' ? undefined : 'sr-only'}>{t(`cells.${cell}`)}</span>
    </span>
  );
}

function ActionCell({ action }: { action: OperatorAction }) {
  const t = useTranslations('ops.team');
  return t(`actions.${action}`);
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const actionColumn = { id: 'action', cell: (row: Row) => <ActionCell action={row.action} /> };
const roleColumns = OPERATOR_ROLES.map((role) => ({
  id: role,
  nowrap: true,
  cell: (row: Row) => <Mark cell={row.cells[role]} />,
}));

/** The seven roles with who holds each, then every action against every role, straight from the permission map. */
export function OperatorRoles({ holders }: { holders: Record<OperatorRole, string[]> }) {
  const t = useTranslations('ops.team');
  const columns: DataTableColumn<Row>[] = [
    { ...actionColumn, header: t('rolesPage.action') },
    ...roleColumns.map((column) => ({ ...column, header: t(`roles.${column.id}.name`) })),
  ];
  return (
    <div className="flex flex-col gap-6">
      <ul aria-label={t('rolesPage.cardsLabel')} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {OPERATOR_ROLES.map((role) => (
          <Card key={role} as="li" title={t(`roles.${role}.name`)} level={2}>
            <p className="text-body text-text-2">{t(`roles.${role}.does`)}</p>
            <p className="mt-3 text-label text-text">
              {holders[role].length > 0 ? holders[role].join(', ') : t('rolesPage.nobody')}
            </p>
          </Card>
        ))}
      </ul>
      <section aria-labelledby="ops-roles-table" className="flex flex-col gap-3">
        <h2 id="ops-roles-table" className="font-display text-section text-text">
          {t('rolesPage.sideBySide')}
        </h2>
        <ul aria-label={t('rolesPage.legendLabel')} className="flex flex-wrap gap-x-6 gap-y-2 text-body">
          {(['yes', 'second_person', 'no'] as const).map((cell) => (
            <li key={cell}>
              <Mark cell={cell} words />
            </li>
          ))}
        </ul>
        <DataTable
          caption={t('rolesPage.sideBySide')}
          columns={columns}
          rows={ROLE_TABLE}
          getRowId={(row) => row.action}
          emptyMessage=""
        />
        <p className="text-body text-text">
          <strong>{t('rolesPage.noCandidates')}</strong> {t('rolesPage.lookInside')}
        </p>
      </section>
    </div>
  );
}
