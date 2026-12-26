import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MasterDataLayout from './layout.tsx';

// AIV-P2-200: every master data page says when a change was sent to a second person and is not live.
const operator = vi.fn(async (_action: string) => ({ userId: 'pia' }));
const waitingRequests = vi.fn(async (): Promise<{ what: string }[] | null> => []);

vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => operator(action),
  waitingRequests: () => waitingRequests(),
}));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

beforeEach(() => {
  vi.clearAllMocks();
  waitingRequests.mockResolvedValue([]);
});

const parts = async () => {
  const layout = (await MasterDataLayout({ children: <main>page</main> })) as ReactElement<{ children: ReactNode[] }>;
  return { html: renderToStaticMarkup(layout), children: layout.props.children };
};

describe('the master data layout (server)', () => {
  it('says how many changes were sent to a second person, counting master data requests only', async () => {
    waitingRequests.mockResolvedValue([{ what: 'skill' }, { what: 'import' }, { what: 'suspend' }]);
    const { html } = await parts();
    expect(html).toContain('2 master data changes were sent to a second person. Nothing is live until they agree.');
    expect(html).toContain('<a href="/ops">See what is waiting</a>');
    expect(html).toContain('<main>page</main>');
  });

  // The page must not move in the tree when the first request appears, or the form that just asked is reset.
  it('keeps the status line in the page, empty, while nothing waits, with the page in the same place', async () => {
    const none = await parts();
    expect(none.html).toBe('<output class="sr-only"></output><main>page</main>');
    waitingRequests.mockResolvedValue([{ what: 'skill' }]);
    const one = await parts();
    for (const { children } of [none, one]) {
      expect(children).toHaveLength(2);
      expect(isValidElement(children[0]) && children[0].type).toBe('output');
      expect(isValidElement(children[1]) && children[1].type).toBe('main');
    }
  });

  it('a failed read of the requests leaves the page as it is; a role that may not read master data is refused', async () => {
    waitingRequests.mockResolvedValue(null);
    expect((await parts()).html).toBe('<output class="sr-only"></output><main>page</main>');
    expect(operator).toHaveBeenCalledWith('master_data.view');
    operator.mockRejectedValueOnce(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(MasterDataLayout({ children: 'page' })).rejects.toThrow('403');
  });
});
