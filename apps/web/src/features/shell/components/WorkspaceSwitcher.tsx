// Deviation from the Main artboard (AIV-P1-055): it draws no workspace in the top bar; the ticket adds the name and,
// with two or more memberships, the "Switch workspace" menu (the shared Menu, AIV-P1-694).
import { useTranslations } from '@credalent/i18n/react';
import { Button, CheckIcon, Menu } from '@credalent/ui';
import type { SwitcherOption } from '../domain/shell.ts';

export type WorkspaceSwitcherProps = {
  /** The open workspace's name. */
  name: string;
  /** Null with one workspace: only the name shows. */
  options: readonly SwitcherOption[] | null;
  onSwitch: (workspaceId: string) => void;
};

const icon = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, 'aria-hidden': true };

export function WorkspaceSwitcher({ name, options, onSwitch }: WorkspaceSwitcherProps) {
  const t = useTranslations('shell.workspaceSwitcher');
  const roles = useTranslations('members.roles');
  if (!options) return <span className="max-w-48 truncate text-body font-bold text-text">{name}</span>;
  return (
    <Menu
      trigger={
        <Button variant="ghost" aria-label={t('open', { name })}>
          <span className="max-w-48 truncate text-text">{name}</span>
          <svg {...icon} className="size-4">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </Button>
      }
      items={options.map((option) => ({
        id: option.id,
        label: t('option', { name: option.name, role: roles(option.role) }),
        // The current workspace carries a check, and "current workspace" in its accessible name (not colour alone).
        name: option.current ? t('current', { name: option.name, role: roles(option.role) }) : undefined,
        icon: option.current ? <CheckIcon /> : null,
        onSelect: () => !option.current && onSwitch(option.id),
      }))}
    />
  );
}
