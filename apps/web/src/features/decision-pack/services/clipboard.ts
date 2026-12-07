/**
 * Copies text the server is still preparing (AIV-P1-306). The clipboard is asked for at once, while the click still
 * counts: Safari refuses a `writeText` that waits for the server first. Never written to browser storage (AGENTS.md 1.2).
 */
export async function copyWhenReady(text: Promise<string>): Promise<void> {
  const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));
  await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
}
