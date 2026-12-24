import { useEffect, useRef, useState } from 'react';
import { useDirectUpload } from '@/features/files';
import {
  hardToSeeOnWhite,
  logoProblem,
  logoSrc,
  parseBrandColor,
  brandForeground,
  contrastRatio,
  DEFAULT_ACCENT,
  type Branding,
  type BrandingSectionView,
  type BrandingStatus,
  type LogoProblem,
} from '../domain/branding.ts';
import { logoPixels } from '../services/logoPixels.ts';
import { saveBranding } from '../services/saveBranding.ts';

/**
 * The Branding section (AIV-P2-077): the name, accent and logo as edited, the logo checked in the browser before it is
 * uploaded, and saving. Nothing is saved until "Save branding"; a refused logo uploads and saves nothing. A logo that will
 * be hard to see on a white page is warned about and still taken (AIV-P1-291).
 */
export function useBrandingController(
  saved: Branding,
  save = saveBranding,
  pixels: (file: Blob) => Promise<Uint8ClampedArray | null> = logoPixels,
): BrandingSectionView {
  const [name, setName] = useState(saved.name);
  const [accent, setAccent] = useState(saved.accent);
  const [brandColorText, setBrandColorText] = useState(saved.brandColor ?? '');
  const [chosen, setChosen] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<LogoProblem | null>(null);
  const [logoHardToSee, setLogoHardToSee] = useState(false);
  // The file whose colours are being read: a slower read of an earlier pick never sets the warning.
  const latest = useRef<File | null>(null);
  const [nameMissing, setNameMissing] = useState(false);
  const [status, setStatus] = useState<BrandingStatus>('idle');
  const upload = useDirectUpload('workspace_logo');
  useEffect(() => () => void (chosen && URL.revokeObjectURL(chosen)), [chosen]);
  const edited = () => setStatus('idle');
  const brandColor = parseBrandColor(brandColorText);
  const brandColorInvalid = brandColorText.trim() !== '' && brandColor === null;

  return {
    name,
    accent,
    brandColorText,
    brandColor,
    onBrand: brandColor && brandForeground(brandColor),
    contrast: brandColor ? contrastRatio(brandColor, brandForeground(brandColor)) : 0,
    brandColorInvalid,
    // A refused or failed upload falls back to the saved logo, so the preview never shows what will not be saved.
    logoSrc: (upload.state.phase !== 'error' && !logoError && chosen) || logoSrc(saved.logoFileId),
    upload: upload.state,
    accept: upload.accept,
    logoError,
    logoHardToSee,
    nameMissing,
    status,
    onName(next) {
      setName(next);
      setNameMissing(false);
      edited();
    },
    onAccent(next) {
      setAccent(next);
      edited();
    },
    onBrandColor(typed) {
      setBrandColorText(typed);
      edited();
    },
    onReset() {
      setAccent(DEFAULT_ACCENT);
      setBrandColorText('');
      edited();
    },
    onLogo(file) {
      edited();
      setLogoHardToSee(false);
      latest.current = file;
      void file.arrayBuffer().then(
        (bytes) => {
          const problem = logoProblem(new Uint8Array(bytes), file.type);
          setLogoError(problem);
          if (problem) return upload.reset();
          setChosen(URL.createObjectURL(file));
          void pixels(file).then((rgba) => {
            if (latest.current === file) setLogoHardToSee(rgba !== null && hardToSeeOnWhite(rgba));
          });
          return upload.onSelect(file);
        },
        () => setLogoError('type'),
      );
    },
    async onSave() {
      if (!name.trim()) return setNameMissing(true);
      if (brandColorInvalid) return;
      const fileId = upload.state.phase === 'done' ? upload.state.fileId : saved.logoFileId;
      setStatus('saving');
      try {
        const result = await save({ name, accent, logoFileId: fileId, brandColor });
        // A plan that changed while the page was open: nothing was saved.
        if ('feature' in result) return setStatus('failed');
        if (result.ok) return setStatus('saved');
        setLogoError(result.error);
        setStatus('idle');
      } catch {
        setStatus('failed');
      }
    },
  };
}
