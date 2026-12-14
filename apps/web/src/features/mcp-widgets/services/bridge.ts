// The MCP Apps bridge (SEP-1865, stable 2026-01-26) from inside a widget's iframe: JSON-RPC 2.0 over postMessage to the
// host, ChatGPT or Claude, which both implement it. Shared by every Credalent widget (AIV-P1-238, AIV-P1-239). The
// widget holds no token and makes no request of its own: data arrives as tool results, and "call a tool" or "open a
// link" are asks the host carries out with its own connection and its own checks.
import {
  fromHost,
  initialThemeOf,
  parseHostMessage,
  pinnedOrigin,
  themeOf,
  toolResultOf,
  type Theme,
  type ToolResult,
} from '../domain/hostMessage';

export type { Theme, ToolResult };

export type HostHandlers = {
  /** The host delivers the result of the tool the widget is linked to (and later ones it re-renders). */
  onToolResult: (result: ToolResult) => void;
  /** The host's theme, at start and when it changes. */
  onTheme: (theme: Theme) => void;
};

export type Host = {
  /** Asks the host to call one of the server's tools; the host applies its own visibility and consent rules. */
  callTool: (name: string, args: Record<string, unknown>) => Promise<ToolResult>;
  /** Asks the host to open a link outside the chat. */
  openLink: (url: string) => Promise<unknown>;
};

/** Connects to the host: `ui/initialize`, then `ui/notifications/initialized`, and keeps the host told of the size. */
export function connectToHost(handlers: HostHandlers): Host {
  let nextId = 1;
  // SAFETY: the host's origin is not known until it answers, so `ui/initialize` (the widget's name and version, no data)
  // goes to '*'. After a successful answer, messages go to that origin and are accepted from no other (bridge.test.ts).
  // shortcut: a host that answers from an opaque origin ("null", which is no valid postMessage target) or with an error
  // leaves the bridge unpinned: later posts go to '*' and any origin is accepted. The widget holds no token and no data
  // beyond its own tool result; check the real hosts' origins in the trial (#902) and refuse an unpinned bridge then.
  let hostOrigin: string | null = null;
  const initializeId = nextId;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const send = (message: Record<string, unknown>) =>
    window.parent.postMessage({ jsonrpc: '2.0', ...message }, hostOrigin ?? '*');
  const request = (method: string, params: Record<string, unknown>) =>
    new Promise<unknown>((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      send({ id, method, params });
    });

  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    // Only the embedding host speaks to the widget, from the origin that answered `ui/initialize`.
    if (event.source !== window.parent || !fromHost(hostOrigin, event.origin)) return;
    const message = parseHostMessage(event.data);
    if (!message) return;
    if (message.id !== undefined && pending.has(message.id) && message.method === undefined) {
      const waiting = pending.get(message.id);
      pending.delete(message.id);
      if (message.id === initializeId && message.error === undefined) hostOrigin = pinnedOrigin(event.origin);
      if (message.error !== undefined) waiting?.reject(new Error('The host refused the request.'));
      else waiting?.resolve(message.result);
      return;
    }
    // A request to the widget needs the answer the widget does not give: only notifications are handled.
    if (message.method === 'ui/notifications/tool-result') handlers.onToolResult(toolResultOf(message.params));
    if (message.method === 'ui/notifications/host-context-changed') {
      const theme = themeOf(message.params);
      if (theme) handlers.onTheme(theme);
    }
  });

  void request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: 'credalent-widget', version: '1.0.0' },
    appCapabilities: {},
  }).then((result) => {
    const theme = initialThemeOf(result);
    if (theme) handlers.onTheme(theme);
    send({ method: 'ui/notifications/initialized', params: {} });
    // The host sizes the inline frame to the widget's content.
    new ResizeObserver(() =>
      send({
        method: 'ui/notifications/size-changed',
        params: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      }),
    ).observe(document.body);
  });

  return {
    callTool: async (name, args) => toolResultOf(await request('tools/call', { name, arguments: args })),
    openLink: (url) => request('ui/open-link', { url }),
  };
}
