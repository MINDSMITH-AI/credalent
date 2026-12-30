import { useFormatter, useTranslations } from '@credalent/i18n/react';
import type { ProtectedLine } from '@credalent/jobs';
import { Note } from '@credalent/ui';

/**
 * The warning shown before a job's words reach candidates (AIV-P1-773): each line they would read (its title and
 * description, or its title alone for an agency client's job) that asks for a gender, an age, a marital status, a
 * nationality or a photo, quoted. Shared by the scoring guide's approval
 * preview and "Edit job details". A warning only: nothing is blocked or edited, the person decides. Nothing is drawn
 * with no line. No artboard draws it.
 */
export function ListedWordingNote({ lines }: { lines: Pick<ProtectedLine, 'line' | 'asks'>[] }) {
  const t = useTranslations('fairWording');
  const format = useFormatter();
  if (lines.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <Note tone="warn" lead={t('listed', { count: lines.length })}>
        {t('consider', { count: lines.length })}
      </Note>
      <ul className="flex list-disc flex-col gap-1 ps-5 text-label text-text">
        {lines.map(({ line, asks }) => (
          <li key={line}>{t('line', { line, asks: format.list(asks.map((trait) => t(`traits.${trait}`))) })}</li>
        ))}
      </ul>
    </div>
  );
}
