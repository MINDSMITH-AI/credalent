import { describe, expect, it, vi } from 'vitest';
import { requireScreen } from '@/features/shell/services/request.ts';
import PacksLayout from './packs/layout.tsx';
import ValueLayout from './value/layout.tsx';

// These sections stream a loading page, so only the layout's check comes before it and keeps the status 404
// (requireScreen's own roles: features/shell/services/request.test.ts).
vi.mock('@/features/shell/services/request.ts', () => ({
  requireScreen: vi.fn(async () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  }),
}));

describe('the section layouts (server)', () => {
  // SAFETY: mutation check: removed requireScreen from value/layout.tsx -> the value case failed (it rendered its children)
  it.each([
    ['packs', PacksLayout],
    ['value', ValueLayout],
  ] as const)('the %s layout asks for its own screen before any page under it', async (id, Layout) => {
    await expect(Layout({ children: 'page' })).rejects.toThrow('404');
    expect(requireScreen).toHaveBeenLastCalledWith(id);
  });
});
