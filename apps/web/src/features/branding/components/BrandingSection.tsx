'use client';
// AIV-P2-077: the Settings artboard's Branding section (docs/01-design/artboards/Settings.dc.html): rows for the
// workspace name, the logo with "Replace", the accent colour, the preview of what a candidate sees, and
// "Save branding". Deviations:
// - "Candidate page address" and "Custom domain" are not built: ADR-016 point 8 defers them to the owner (AIV-P5-021);
// - the section's card, title and lead are drawn by SettingsSection on the Settings page (AIV-P1-108);
// - the accents are a radio group drawn as segments (SegmentedControl) where the artboard draws pressed buttons: the
//   ticket asks for labelled radios; each keeps its swatch and its name;
// - the logo's hint ("Square, at least 256 px. PNG or SVG.") sits beside its button, as the shared FilePicker draws it,
//   not under the row's title; the upload's progress, status and refusal lines are the FilePicker's;
// - the preview names the workspace as typed; a workspace stores no location (each job has its own), so its line says so;
// - the preview card follows the theme's surface and text tokens where the artboard paints it white in both themes;
// - a recruiter, hiring owner or interviewer sees the values read-only with a line saying only an admin changes them,
//   and no "Replace" or "Save branding" (the ticket);
// - beside "Replace", a stored logo shows on a light and on a dark surface, and a logo that will be hard to see on a
//   white page is warned about, not refused (AIV-P1-291). The artboard draws one tile;
// - an in-house team, which sends no client pack, sees no agency colour and no client preview (AIV-P1-786).

import { useTranslations } from '@credalent/i18n/react';
import {
  BrandScope,
  BrandTile,
  Button,
  Card,
  CheckIcon,
  FilePicker,
  Input,
  Label,
  Note,
  SegmentedControl,
  SuccessBanner,
} from '@credalent/ui';
import { useEffect, useRef, type ReactNode } from 'react';
import { initials } from '@/features/shell/domain/shell.ts';
import {
  ACCENTS,
  BRAND_INK,
  BRAND_PRESETS,
  brandForeground,
  type Accent,
  type BrandingSectionView,
} from '../domain/branding.ts';

const row = 'flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-border py-4';
const titleCol = 'flex min-w-0 flex-[1_1_280px] flex-col gap-1';
const note = 'text-meta text-text-2';
const SWATCH: Record<Accent, string> = {
  teal: 'bg-accent-teal',
  ink: 'bg-accent-ink',
  mulberry: 'bg-accent-mulberry',
  amber: 'bg-accent-amber',
};

export function BrandingSection({
  view,
  canEdit,
  lockedNote,
  clientPacks = true,
}: {
  view: BrandingSectionView;
  canEdit: boolean;
  /** An agency sends packs to clients; an in-house team has none, so no colour for one is offered (AIV-P1-786). */
  clientPacks?: boolean;
  /** Why nothing can be changed, in place of the admin-only line (the plan lock, AIV-P5-070). */
  lockedNote?: ReactNode;
}) {
  const t = useTranslations('branding');
  const tForm = useTranslations('forms');
  const tFiles = useTranslations('files');
  const { upload } = view;
  const busy = upload.phase === 'uploading' || upload.phase === 'checking';
  const brand = !!view.brandColor;
  const logo = useRef<HTMLDivElement>(null);
  // A refused logo is where to look, however far down "Save branding" is (AIV-P1-786).
  useEffect(() => {
    if (view.logoError) logo.current?.querySelector<HTMLElement>('button, input')?.focus();
  }, [view.logoError]);
  const tile = (
    <BrandTile
      label={t('logo.alt', { name: view.name })}
      initials={initials(view.name)}
      logoSrc={view.logoSrc}
      accent={view.accent}
      brand={brand}
    />
  );
  return (
    <BrandScope color={view.brandColor} onColor={view.onBrand}>
      <form
        noValidate
        className="flex flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canEdit || busy) return;
          const refused = !view.name.trim() ? 'branding-name' : view.brandColorInvalid ? 'branding-hex' : null;
          void view.onSave();
          // Focus scrolls the field and its error into view (AIV-P1-786).
          if (refused) document.getElementById(refused)?.focus();
        }}
      >
        {lockedNote ??
          (!canEdit && (
            <Card tone="inset" className="mb-4 bg-surface-subtle">
              <p className="text-body">{t('readOnly')}</p>
            </Card>
          ))}

        <div className={row}>
          <div className={titleCol}>
            <Label htmlFor="branding-name">{t('name.label')}</Label>
          </div>
          <div className="flex flex-col gap-1">
            <Input
              id="branding-name"
              className="min-w-60"
              autoComplete="organization"
              value={view.name}
              readOnly={!canEdit}
              aria-invalid={view.nameMissing || undefined}
              aria-describedby={view.nameMissing ? 'branding-name-error' : undefined}
              onChange={(event) => view.onName(event.target.value)}
            />
            {view.nameMissing && (
              <p id="branding-name-error" role="alert" className="text-meta font-bold text-err-text">
                {t('name.required')}
              </p>
            )}
          </div>
        </div>

        <div ref={logo} className={row}>
          <div className={titleCol}>
            <span className="font-bold text-text">{t('logo.label')}</span>
            {!canEdit && <p className={note}>{t('logo.help')}</p>}
          </div>
          <div className="flex items-start gap-3">
            {view.logoSrc ? (
              // The logo as it will sit on a light and on a dark page (AIV-P1-291): each surface scopes its theme.
              <span className="flex gap-2">
                {(['light', 'dark'] as const).map((theme) => (
                  <span key={theme} data-theme={theme} className="rounded-control border border-border bg-surface p-2">
                    <BrandTile
                      label={t(theme === 'light' ? 'logo.onLight' : 'logo.onDark', { name: view.name })}
                      initials={initials(view.name)}
                      logoSrc={view.logoSrc}
                      accent={view.accent}
                    />
                  </span>
                ))}
              </span>
            ) : (
              tile
            )}
            {canEdit && (
              <FilePicker
                label={view.logoSrc ? t('logo.replace') : t('logo.upload')}
                hint={t('logo.help')}
                accept={view.accept}
                disabled={busy}
                onSelect={(files) => files[0] && view.onLogo(files[0])}
                progress={upload.phase === 'uploading' ? upload.percent : null}
                status={
                  upload.phase === 'uploading'
                    ? tFiles('uploading', { percent: upload.percent })
                    : upload.phase === 'checking'
                      ? tFiles('stillChecking')
                      : null
                }
                error={
                  view.logoError
                    ? t(`logo.${view.logoError}`)
                    : upload.phase === 'error'
                      ? tFiles(upload.message)
                      : null
                }
              />
            )}
          </div>
          {/* Mounted empty, so the warning is announced when it appears (AIV-P1-291). */}
          <output className="block basis-full empty:hidden">
            {view.logoHardToSee && (
              <Note tone="warn" lead={t('logo.warning')}>
                {t('logo.lowContrast')}
              </Note>
            )}
          </output>
        </div>

        <div className={row}>
          <div className={titleCol}>
            <span className="font-bold text-text">{t('accent.label')}</span>
            <span className="text-meta text-text-2">{t('accent.note')}</span>
          </div>
          <SegmentedControl
            legend={<span className="sr-only">{t('accent.label')}</span>}
            value={view.accent}
            disabled={!canEdit}
            onValueChange={(value) => view.onAccent(value as Accent)}
            options={ACCENTS.map((accent) => ({
              value: accent,
              label: (
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className={`size-4 rounded-xs ${SWATCH[accent]}`} />
                  {t(`accents.${accent}`)}
                </span>
              ),
            }))}
          />
        </div>

        {(clientPacks || view.brandColorText !== '') && (
          <div className={row}>
            <div className={titleCol}>
              <Label htmlFor="branding-hex">{t('brand.label')}</Label>
              <span className="text-meta text-text-2">{t('brand.note')}</span>
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {BRAND_PRESETS.map((colour, index) => (
                  <BrandScope key={colour} color={colour} onColor={brandForeground(colour)} className="flex">
                    <button
                      type="button"
                      disabled={!canEdit}
                      aria-label={t('brand.preset', { n: index + 1 })}
                      aria-pressed={view.brandColor === colour}
                      onClick={() => view.onBrandColor(colour)}
                      className="grid size-11 cursor-pointer place-items-center rounded-control border border-border-strong bg-agency text-on-agency aria-pressed:border-4 aria-pressed:border-text"
                    >
                      {/* Selected: a thick ink border and a check, never the focus ring's outline. */}
                      {view.brandColor === colour && <CheckIcon />}
                    </button>
                  </BrandScope>
                ))}
                <input
                  type="color"
                  aria-label={t('brand.picker')}
                  disabled={!canEdit}
                  value={view.brandColor ?? BRAND_PRESETS[0]}
                  onChange={(event) => view.onBrandColor(event.target.value)}
                  className="size-11 cursor-pointer rounded-control border border-border-strong bg-transparent p-1"
                />
                <Input
                  id="branding-hex"
                  className="w-32"
                  placeholder={t('brand.hexHint')}
                  autoComplete="off"
                  maxLength={7}
                  value={view.brandColorText}
                  readOnly={!canEdit}
                  aria-invalid={view.brandColorInvalid || undefined}
                  aria-describedby="branding-hex-note"
                  onChange={(event) => view.onBrandColor(event.target.value)}
                />
                {canEdit && (
                  <Button type="button" variant="secondary" onClick={view.onReset}>
                    {t('brand.reset')}
                  </Button>
                )}
              </div>
              <p
                id="branding-hex-note"
                role={view.brandColorInvalid ? 'alert' : undefined}
                className={view.brandColorInvalid ? 'text-meta font-bold text-err-text' : note}
              >
                {view.brandColorInvalid
                  ? t('brand.invalid')
                  : view.brandColor && view.onBrand
                    ? t('brand.text', {
                        tone: t(view.onBrand === BRAND_INK ? 'brand.dark' : 'brand.light'),
                        ratio: view.contrast.toFixed(1),
                      })
                    : t('brand.none')}
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <span className="text-meta font-bold text-text-2">{t('preview.label')}</span>
          <Card flush className="max-w-140">
            <div className="flex items-center gap-3 border-b border-border px-5 py-4">
              {tile}
              <span className="text-card font-bold text-text">{view.name}</span>
              <span className="ms-auto text-meta text-text-2">{t('preview.poweredBy')}</span>
            </div>
            <div className="flex flex-col gap-2 p-5">
              <span className="text-section font-bold text-text">{t('preview.job')}</span>
              <span className="text-body text-text-2">{t('preview.where', { name: view.name })}</span>
              <span
                className={`self-start rounded-control px-4 py-3 text-body font-bold ${brand ? 'bg-agency text-on-agency' : `text-on-accent ${SWATCH[view.accent]}`}`}
              >
                {t('preview.apply')}
              </span>
            </div>
          </Card>
          {clientPacks && (
            <>
              <span className="text-meta font-bold text-text-2">{t('preview.client')}</span>
              <Card flush className="max-w-140 overflow-hidden">
                <div
                  className={`flex items-center gap-3 px-5 py-5 ${brand ? 'bg-agency text-on-agency' : `text-on-accent ${SWATCH[view.accent]}`}`}
                >
                  <span aria-hidden="true">{tile}</span>
                  <span className="text-card font-bold">{view.name}</span>
                </div>
                <div className="flex flex-col gap-1 p-5">
                  <span className="text-section font-bold text-text">{t('preview.job')}</span>
                  <span className="text-meta text-text-2">{t('preview.poweredBy')}</span>
                </div>
              </Card>
            </>
          )}
        </div>

        {canEdit && (
          <div className="flex flex-col gap-3 pt-4">
            <SuccessBanner>{view.status === 'saved' && t('saved')}</SuccessBanner>
            {view.status === 'failed' && (
              <p role="alert" className="text-body font-bold text-err-text">
                {t('failed')}
              </p>
            )}
            <div>
              <Button
                aria-label={view.status === 'saving' ? undefined : t('save')}
                type="submit"
                variant="secondary"
                disabled={busy || view.status === 'saving'}
              >
                {view.status === 'saving' ? t('saving') : tForm('save')}
              </Button>
            </div>
          </div>
        )}
      </form>
    </BrandScope>
  );
}
