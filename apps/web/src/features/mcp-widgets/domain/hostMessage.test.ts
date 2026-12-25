import { describe, expect, it } from 'vitest';
import {
  failureOf,
  fromHost,
  initialThemeOf,
  parseHostMessage,
  pinnedOrigin,
  themeOf,
  toolResultOf,
} from './hostMessage';

describe('what the host may say to a widget', () => {
  it('accepts a JSON-RPC 2.0 message and drops anything else', () => {
    expect(parseHostMessage({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: {} })).not.toBeNull();
    expect(parseHostMessage({ method: 'ui/notifications/tool-result' })).toBeNull();
    expect(parseHostMessage({ jsonrpc: '1.0', method: 'x' })).toBeNull();
    expect(parseHostMessage({ jsonrpc: '2.0', id: 'one' })).toBeNull();
    expect(parseHostMessage('ui/notifications/tool-result')).toBeNull();
    expect(parseHostMessage(null)).toBeNull();
  });

  it('knows only the light and dark themes', () => {
    expect(themeOf({ theme: 'dark' })).toBe('dark');
    expect(themeOf({ theme: 'sepia' })).toBeNull();
    expect(themeOf('dark')).toBeNull();
    expect(initialThemeOf({ hostContext: { theme: 'light' } })).toBe('light');
    expect(initialThemeOf({ hostContext: { theme: 3 } })).toBeNull();
    expect(initialThemeOf(undefined)).toBeNull();
  });

  it('turns a tool result that does not fit into an error result, never a guess', () => {
    expect(toolResultOf({ structuredContent: { a: 1 }, isError: false })).toEqual({
      structuredContent: { a: 1 },
      isError: false,
    });
    expect(toolResultOf({ structuredContent: {}, isError: 'no' })).toEqual({ isError: true });
    expect(toolResultOf('text')).toEqual({ isError: true });
    expect(toolResultOf(undefined)).toEqual({ isError: true });
  });
});

describe('the host is the origin that answered ui/initialize', () => {
  // SAFETY: mutation check: fromHost returned true for any origin -> the other-origin case failed
  it('accepts any origin before the host has answered, then only that one', () => {
    expect(fromHost(null, 'https://chatgpt.example')).toBe(true);
    expect(fromHost('https://host.example', 'https://host.example')).toBe(true);
    expect(fromHost('https://host.example', 'https://other.example')).toBe(false);
    expect(fromHost('https://host.example', 'null')).toBe(false);
  });

  it('cannot pin an opaque origin, which is no valid postMessage target', () => {
    expect(pinnedOrigin('https://host.example')).toBe('https://host.example');
    expect(pinnedOrigin('null')).toBeNull();
    expect(pinnedOrigin('')).toBeNull();
  });
});

const said = (text: string, isError = true) => ({ isError, content: [{ type: 'text', text }] });
describe('failureOf: a refusal of access or any other error (AIV-P1-547)', () => {
  const refusal = 'You do not have access to this. Ask your workspace admin.';
  it('is refused only for the exact refusal on an error result', () => {
    expect(failureOf(said(refusal), refusal)).toBe('refused');
    expect(failureOf(said(refusal, false), refusal)).toBe('error');
    expect(failureOf(said('This job is closed.'), refusal)).toBe('error');
    expect(failureOf({ isError: true }, refusal)).toBe('error');
    expect(failureOf({ isError: true, content: 'not a list' }, refusal)).toBe('error');
  });
});
