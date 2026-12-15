// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { connectToHost } from './bridge.ts';

// AIV-P1-532: where the widget's messages go, and whose it believes. jsdom's window is its own parent, so the host is
// played by dispatching message events whose `source` is that window.
const HOST = 'https://host.example';
const EVIL = 'https://evil.example';

let posts: { message: { method?: string }; target: string }[];
const handlers = { onToolResult: vi.fn(), onTheme: vi.fn() };
const hostSays = (data: unknown, origin = HOST, source: MessageEventSource | null = window) =>
  window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
const answerInitialize = async (origin = HOST) => {
  hostSays({ jsonrpc: '2.0', id: 1, result: { hostContext: { theme: 'dark' } } }, origin);
  await vi.waitFor(() => expect(posts.some((p) => p.message.method === 'ui/notifications/initialized')).toBe(true));
};

beforeEach(() => {
  posts = [];
  handlers.onToolResult.mockClear();
  handlers.onTheme.mockClear();
  vi.spyOn(window, 'postMessage').mockImplementation(((message: { method?: string }, target: string) => {
    posts.push({ message, target });
  }) as never);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  connectToHost(handlers);
});

describe('the bridge to the host', () => {
  it('sends ui/initialize to "*" (the host is not known yet) and everything after it to the host that answered', async () => {
    expect(posts).toEqual([
      expect.objectContaining({ target: '*', message: expect.objectContaining({ method: 'ui/initialize' }) }),
    ]);
    await answerInitialize();
    // SAFETY: mutation check: send() always targeted '*' -> this test failed
    expect(posts.at(-1)).toMatchObject({ target: HOST, message: { method: 'ui/notifications/initialized' } });
    expect(handlers.onTheme).toHaveBeenCalledWith('dark');
  });

  it('believes only the host that answered: a result from another origin or another window is dropped', async () => {
    await answerInitialize();
    const result = { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { a: 1 } } };
    // SAFETY: mutation check: fromHost accepted any origin -> the first call below was delivered and this test failed
    hostSays(result, EVIL);
    hostSays(result, HOST, null);
    expect(handlers.onToolResult).not.toHaveBeenCalled();
    hostSays(result);
    expect(handlers.onToolResult).toHaveBeenCalledWith({ structuredContent: { a: 1 } });
  });

  it('turns a result that does not fit into an error result, and drops a message that is not JSON-RPC', async () => {
    await answerInitialize();
    hostSays({ method: 'ui/notifications/tool-result', params: {} });
    expect(handlers.onToolResult).not.toHaveBeenCalled();
    hostSays({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { isError: 'yes' } });
    expect(handlers.onToolResult).toHaveBeenCalledWith({ isError: true });
  });

  it('stays unpinned for an opaque origin, as the shortcut in bridge.ts says', async () => {
    await answerInitialize('null');
    expect(posts.at(-1)?.target).toBe('*');
  });
});
