import { useTranslations } from '@credalent/i18n/react';
import { ButtonRow, Button, buttonClassName, Card, CardRadioGroup, Input, SuccessBanner } from '@credalent/ui';
import { Check, X } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { ADD_ROLES, roleGuide, type AddPeopleView, type AddRole } from '../domain/addPeople.ts';

// The parts of "Add people" (AIV-P2-209, R-TeamInvite.dc.html), the first two shared with a person's page (AIV-P2-212);
// each page's deviations are listed in AddPeople.tsx and TeamPerson.tsx.

/** Where Cancel and "Back to Team" go: the members list. */
export const TEAM = '/app/settings/members' as Route;
/** The same for a group's leader, who has no team list. */
export const GROUPS = '/app/settings/groups' as Route;

/** The roles a person is added with or changed to, each with its one line: all four unless `roles`. Never the owner. */
export function RoleCards({
  legend,
  value,
  onChange,
  roles = ADD_ROLES,
}: {
  legend: string;
  value: AddRole;
  onChange: (role: AddRole) => void;
  roles?: readonly AddRole[];
}) {
  const t = useTranslations('members');
  return (
    <CardRadioGroup
      legend={legend}
      className="[&>div]:sm:grid-cols-2"
      value={value}
      onValueChange={(next) => onChange(roles.find((role) => role === next) ?? value)}
      options={roles.map((role) => ({
        value: role,
        label: (
          <>
            <b className="text-card">{t(`roles.${role}`)}</b>
            <span className="text-meta text-text-2">{t(`add.does.${role}`)}</span>
          </>
        ),
      }))}
    />
  );
}

/** "<Role> can" and "Cannot": the join page's lines for the role, and what the permission table refuses it. */
export function RoleLists({ role }: { role: AddRole }) {
  const t = useTranslations('members');
  const tCan = useTranslations('join.can.lines');
  const { can, cannot } = roleGuide(role);
  return (
    <Card contentClassName="flex flex-col gap-4">
      <section aria-labelledby="add-role-can" className="flex flex-col gap-3">
        <h2 id="add-role-can" className="text-card font-bold text-text">
          {t('add.can', { role: t(`roles.${role}`) })}
        </h2>
        <ul className="flex flex-col gap-3 text-body text-text">
          {can.map((line) => (
            <li key={line} className="flex items-start gap-2">
              <Check aria-hidden="true" className="mt-1 size-4 shrink-0 text-ok-text" />
              {tCan(line)}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="add-role-cannot" className="flex flex-col gap-3">
        <h2 id="add-role-cannot" className="text-label font-bold text-text">
          {t('add.cannotTitle')}
        </h2>
        <ul className="flex flex-col gap-3 text-body text-text-2">
          {cannot.map((line) => (
            <li key={line} className="flex items-start gap-2">
              <X aria-hidden="true" className="mt-1 size-4 shrink-0" />
              {t(`add.cannot.${line}`)}
            </li>
          ))}
        </ul>
      </section>
    </Card>
  );
}

/** After sending: who was invited, each link once to copy where no email is sent, and where to go next. */
export function Sent({ view, outbound }: { view: AddPeopleView; outbound: boolean }) {
  const t = useTranslations('members');
  const { result } = view;
  if (!result) return null;
  const count = result.people.length;
  return (
    <div className="flex flex-col gap-4">
      <SuccessBanner>
        {t(result.again ? (view.leads ? 'add.againLead' : 'add.again') : outbound ? 'add.sent' : 'add.made', { count })}
        {!outbound &&
          !result.again &&
          ` ${t('add.linkOnce', { expiresAt: new Date(result.people[0]?.expiresAt ?? 0) })}`}
      </SuccessBanner>
      <Card>
        <ul aria-label={t('add.invited')} className="flex flex-col gap-3">
          {result.people.map((person) => {
            const link = person.path ? view.link({ ...person, path: person.path }) : null;
            return (
              <li key={person.email} className="flex flex-col gap-1">
                <span className="font-bold wrap-anywhere text-text">{person.email}</span>
                {link && (
                  <span className="flex flex-wrap items-center gap-2">
                    <Input
                      readOnly
                      aria-label={t('link.title', { email: person.email })}
                      value={link.url}
                      className="min-w-0 flex-1"
                      onFocus={(event) => event.target.select()}
                    />
                    <Button onClick={link.onCopy}>{t('link.copy')}</Button>
                    {/* Mounted empty with the row: a status that mounts with its text in it is often not announced. */}
                    <output className="basis-full text-meta text-text-2">
                      {link.copied && t(`link.copied.${link.copied}`)}
                    </output>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      <ButtonRow
        secondary={<Button onClick={view.onAddMore}>{t('add.more')}</Button>}
        main={
          <Link href={view.leads ? GROUPS : TEAM} className={buttonClassName('primary')}>
            {t(view.leads ? 'add.backGroups' : 'add.back')}
          </Link>
        }
      />
    </div>
  );
}
