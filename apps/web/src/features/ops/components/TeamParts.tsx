'use client';

import type { OperatorRole } from '@credalent/ops';
import { OPERATOR_ROLES } from '@credalent/ops';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Input, RadioGroup } from '@credalent/ui';
import { Check, Minus, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { roleCan, type RoleCell } from '../domain/team.ts';

// The parts the add-people form and a person's page share (AIV-P2-202, AIV-P2-203; A-TeamInvite and A-TeamPerson draw
// the same role cards and the same "can" card). Their deviations are listed in TeamInvite.tsx and TeamPerson.tsx.

/** The seven roles, each with its one line; a role the viewer may not give is shown and cannot be picked. */
export function RolePicker({
  legend,
  value,
  onChange,
  disabled = [],
  note,
}: {
  legend: ReactNode;
  value: OperatorRole;
  onChange: (role: OperatorRole) => void;
  disabled?: readonly OperatorRole[];
  /** A word after a role's name, such as "now" on the role the person holds. */
  note?: Partial<Record<OperatorRole, string>>;
}) {
  const t = useTranslations('ops.team');
  return (
    <RadioGroup
      legend={legend}
      value={value}
      onValueChange={(next) => onChange(OPERATOR_ROLES.find((role) => role === next) ?? value)}
      options={OPERATOR_ROLES.map((role) => ({
        value: role,
        disabled: disabled.includes(role),
        label: (
          <span>
            <span className="font-bold">{t(`roles.${role}.name`)}</span>
            {note?.[role] && <span className="ms-2 text-text-2">{note[role]}</span>}
            <span className="ms-2 text-text-2">{t(`roles.${role}.does`)}</span>
          </span>
        ),
      }))}
    />
  );
}

const marks: Record<RoleCell, typeof Check> = { yes: Check, second_person: Users, no: Minus };
const tones: Record<RoleCell, string> = { yes: 'text-ok-text', second_person: 'text-text', no: 'text-text-2' };

/** What the role can do alone, only with a second person, and cannot: read from the permission map the server checks. */
export function RoleCan({ role }: { role: OperatorRole }) {
  const t = useTranslations('ops.team');
  const can = roleCan(role);
  return (
    <Card contentClassName="flex flex-col gap-4">
      {(['yes', 'second_person', 'no'] as const).map((cell) => {
        const Icon = marks[cell];
        return (
          can[cell].length > 0 && (
            <section key={cell} aria-labelledby={`ops-role-can-${cell}`} className="flex flex-col gap-2">
              <h2 id={`ops-role-can-${cell}`} className="text-label font-bold text-text">
                {t(`can.${cell}`, { role: t(`roles.${role}.name`) })}
              </h2>
              <ul className="flex flex-col gap-1.5 text-body">
                {can[cell].map((action) => (
                  <li key={action} className={`flex items-start gap-2 ${cell === 'no' ? 'text-text-2' : 'text-text'}`}>
                    <Icon aria-hidden="true" className={`mt-1 size-4 shrink-0 ${tones[cell]}`} />
                    {t(`actions.${action}`)}
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
    </Card>
  );
}

/** A single-use link shown once, to copy and send by hand where Credalent sends no email. */
export function CopyLinkRow({ label, link, onCopy }: { label: string; link: string; onCopy: (link: string) => void }) {
  const t = useTranslations('ops.team');
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Input
        readOnly
        aria-label={label}
        value={link}
        className="min-w-0 flex-1"
        onFocus={(event) => event.target.select()}
      />
      <Button size="compact" onClick={() => onCopy(link)}>
        {t('copyLink')}
      </Button>
    </span>
  );
}
