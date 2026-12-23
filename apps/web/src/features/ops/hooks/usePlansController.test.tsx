// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { usePlansController } from './usePlansController.ts';

// AIV-P5-042: what the list says after the default mark changes.
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

describe('the notice after a change to the default plan', () => {
  it('names the plan marked, and the plan unmarked', () => {
    const { result } = renderHook(() => usePlansController(), {
      wrapper: ({ children }: { children: ReactNode }) => <IntlProvider {...intl}>{children}</IntlProvider>,
    });
    act(() => result.current.onDefaultChanged('Team', true));
    expect(result.current.notice).toBe('Team is now the default plan.');
    act(() => result.current.onDefaultChanged('Team', false));
    expect(result.current.notice).toBe('Team is no longer the default plan.');
  });
});
