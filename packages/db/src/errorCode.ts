/** The SDK error's string `code` (e.g. a Service Bus code), else "unknown". Never its message, which can carry values. */
export const errorCode = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
};
