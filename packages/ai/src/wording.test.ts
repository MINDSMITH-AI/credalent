import { describe, expect, it } from 'vitest';
import { clientAsOrganisation } from './wording.ts';

describe('clientAsOrganisation (AIV-P1-800)', () => {
  it.each([
    ["How did you rank that client's backlog?", "How did you rank that organisation's backlog?"],
    ['That client’s payments API: what broke?', 'That organisation’s payments API: what broke?'],
    ['Why did that client library fail?', 'Why did that client library fail?'],
    ['a feature that clients asked for', 'a feature that clients asked for'],
    ['How did that client-server link fail?', 'How did that client-server link fail?'],
    ['How did that client team use it?', 'How did that client team use it?'],
    ['How did you explain it to the client?', 'How did you explain it to the client?'],
  ])('%s', (said, shown) => expect(clientAsOrganisation(said)).toBe(shown));
});
