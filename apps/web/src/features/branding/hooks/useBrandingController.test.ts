/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBrandingController } from './useBrandingController.ts';

// AIV-P1-291: a logo that will be hard to see on a white page is warned about and still uploaded. Synthetic only.
const onSelect = vi.fn();
vi.mock('@/features/files', () => ({
  useDirectUpload: () => ({ state: { phase: 'idle' }, accept: 'image/png,image/svg+xml', onSelect, reset: vi.fn() }),
}));
vi.mock('../services/saveBranding.ts', () => ({ saveBranding: vi.fn() }));

/** A 256 px square PNG as the logo rules read it: the signature and its IHDR chunk. */
function png() {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, 256);
  view.setUint32(20, 256);
  return new File([bytes], 'logo.png', { type: 'image/png' });
}
const WHITE = Uint8ClampedArray.from({ length: 400 }, () => 255);
const INK = Uint8ClampedArray.from({ length: 400 }, (_, i) => (i % 4 === 3 ? 255 : 20));
const saved = { name: 'Gulf Talent Partners', accent: 'ink' as const, logoFileId: null, brandColor: null };

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => 'blob:logo');
  URL.revokeObjectURL = vi.fn();
});

describe('Scenario: A low-contrast logo is warned', () => {
  it('a white logo on a transparent background is warned about, and still uploaded', async () => {
    const { result } = renderHook(() => useBrandingController(saved, vi.fn(), async () => WHITE));
    act(() => result.current.onLogo(png()));
    await waitFor(() => expect(result.current.logoHardToSee).toBe(true));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(result.current.logoError).toBeNull();
  });

  it('an ink logo is not warned about', async () => {
    const pixels = vi.fn(async () => INK);
    const { result } = renderHook(() => useBrandingController(saved, vi.fn(), pixels));
    act(() => result.current.onLogo(png()));
    await waitFor(() => expect(pixels).toHaveBeenCalledOnce());
    expect(result.current.logoHardToSee).toBe(false);
    expect(onSelect).toHaveBeenCalledOnce();
  });
});

describe("Scenario: An agency's own colour (ADR-016 point 8)", () => {
  it('saves a valid colour upper-cased with its computed text colour, and removing it keeps the accent', async () => {
    const save = vi.fn(async (b) => ({ ok: true as const, branding: b }));
    const { result } = renderHook(() => useBrandingController({ ...saved, accent: 'teal' }, save));
    act(() => result.current.onBrandColor('#ffda33'));
    expect(result.current).toMatchObject({ brandColor: '#FFDA33', onBrand: '#000000', brandColorInvalid: false });
    expect(result.current.contrast).toBeGreaterThanOrEqual(4.5);
    await act(() => result.current.onSave());
    expect(save).toHaveBeenCalledWith({ name: saved.name, accent: 'teal', logoFileId: null, brandColor: '#FFDA33' });
    act(() => result.current.onReset());
    expect(result.current).toMatchObject({ accent: 'teal', brandColor: null, brandColorText: '' });
  });

  it('refuses to save while the colour box holds something that is not a colour', async () => {
    const save = vi.fn();
    const { result } = renderHook(() => useBrandingController(saved, save));
    act(() => result.current.onBrandColor('url(x)'));
    expect(result.current.brandColorInvalid).toBe(true);
    await act(() => result.current.onSave());
    expect(save).not.toHaveBeenCalled();
  });
});
