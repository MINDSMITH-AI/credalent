import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, Input } from '@credalent/ui';
import Link from 'next/link';
import type { Route } from 'next';
import { useId } from 'react';
import type { JobSwitcherView, SwitchJob } from '../domain/switcher.ts';

/**
 * "Switch job" (AIV-P1-712, RX-Jobs artboard): a searchable combobox in a dialog beside the title, keeping the step you are
 * on. Deviations: the artboard draws a popover under the title; a dialog gives the one focus return and Escape path the
 * shared components already have, and holds the list at 200% zoom. Only jobs the member may see are passed in.
 */
export function JobSwitcher({ view, jobId }: { view: JobSwitcherView; jobId: string }) {
  const t = useTranslations('jobHeader.switch');
  const id = useId();
  const options = view.shown;
  return (
    <>
      <Dialog
        open={view.open}
        onOpenChange={view.onOpenChange}
        title={t('title')}
        description={t('hint')}
        closeLabel={t('close')}
        trigger={
          <Button variant="secondary" aria-haspopup="dialog">
            {t('button')}
          </Button>
        }
      >
        <Input
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the ARIA combobox pattern on a text input: no native element filters a list and keeps focus in the field
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-label={t('search')}
          aria-activedescendant={options.length ? `${id}-${view.active}` : undefined}
          placeholder={t('search')}
          value={view.query}
          onChange={(event) => view.onQueryChange(event.target.value)}
          onKeyDown={view.onKeyDown}
        />
        <output className="sr-only">{t('found', { count: options.length })}</output>
        {options.length === 0 ? (
          <p className="text-body text-text-2">{t('none')}</p>
        ) : (
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role -- the combobox's popup; a native select cannot sit beside a search field
          <ul id={`${id}-list`} role="listbox" aria-label={t('title')} className="flex flex-col gap-1">
            {options.map((job: SwitchJob, index) => (
              // The input keeps focus and names the active option (aria-activedescendant); arrows and Enter act on it.
              // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- the click is the pointer's way; the keys are the input's
              <li
                key={job.id}
                id={`${id}-${index}`}
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role -- an option of the combobox: the input holds focus and handles the keys
                role="option"
                aria-selected={index === view.active}
                onClick={() => view.onPick(job)}
                className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-control px-3 py-2 text-body text-text hover:bg-surface-subtle ${index === view.active ? 'bg-brand-subtle' : ''}`}
              >
                <span className="min-w-0 truncate">{job.title}</span>
                <span className="flex-none text-meta text-text-2">
                  {job.id === jobId
                    ? t('current')
                    : job.closed
                      ? t('status.closed')
                      : job.approved
                        ? t('status.open')
                        : t('status.draft')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Dialog>
      {/* The pick's one navigation: a real link, so the unsaved-changes guard sees it. */}
      {/* oxlint-disable-next-line jsx-a11y/anchor-has-content -- hidden and never focused: only a pick clicks it */}
      <Link ref={view.go} href={view.goHref as Route} tabIndex={-1} aria-hidden="true" className="hidden" />
    </>
  );
}
