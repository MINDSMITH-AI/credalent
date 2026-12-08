import { describe, expect, it } from 'vitest';
import { inlineScript } from './inlineScript.ts';

// AIV-P1-419 (CodeQL js/incomplete-string-escaping-or-encoding): every occurrence, in any case, not the first or one spelling.
describe('inlineScript', () => {
  // SAFETY: mutation check: replaced with replaceAll('</script', ...) (case-sensitive) -> the </SCRIPT case failed
  it.each([
    ['a</script>b</script>c', 'a<\\/script>b<\\/script>c'],
    ['x</SCRIPT>y</Script >', 'x<\\/SCRIPT>y<\\/Script >'],
    ['no end tag here', 'no end tag here'],
  ])('%s', (input, expected) => {
    expect(inlineScript(input)).toBe(expected);
  });
});
