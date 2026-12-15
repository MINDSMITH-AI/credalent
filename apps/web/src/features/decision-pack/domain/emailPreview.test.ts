import { describe, expect, it } from 'vitest';
import { invitationNote } from './emailPreview.ts';

// AIV-P1-551: the recruiter's note goes in the invitation email only when it names nobody on the job. Synthetic cast.
const names = ['Sara Al Qahtani', 'Arjun Menon', null];

describe('invitationNote', () => {
  it('keeps a note that names nobody, trimmed', () => {
    expect(invitationNote('  Three strong people for the evaluation work.  ', names)).toBe(
      'Three strong people for the evaluation work.',
    );
  });

  // SAFETY: mutation check: `named` forced to false -> "leaves out a note that names anyone on the job" failed
  it.each(['I would start with Sara.', 'ARJUN is the safer bet', 'Ask Menon about queues', 'Speak with al qahtani'])(
    'leaves out a note that names anyone on the job: %s',
    (note) => {
      expect(invitationNote(note, names)).toBeNull();
    },
  );

  it('an empty note is the standard introduction', () => {
    expect(invitationNote('   ', names)).toBeNull();
  });
});
