import { buttonClassName } from '@credalent/ui';
import type { SwitcherOption } from '@/features/shell/domain/shell.ts';
import { switchWorkspace } from '@/features/shell/services/switchWorkspace.ts';

/** A way out of a page that opens nothing: the member's other workspaces (AIV-P1-346, AIV-P2-037). */
export function OtherWorkspaces({ label, others }: { label: string; others: SwitcherOption[] }) {
  if (others.length === 0) return null;
  return (
    <details className="w-full">
      <summary className={`${buttonClassName('secondary')} cursor-pointer`}>{label}</summary>
      <ul className="mt-2 flex flex-col gap-2">
        {others.map(({ id, name }) => (
          <li key={id}>
            <form action={switchWorkspace.bind(null, id)}>
              <button type="submit" className={buttonClassName('secondary')}>
                {name}
              </button>
            </form>
          </li>
        ))}
      </ul>
    </details>
  );
}
