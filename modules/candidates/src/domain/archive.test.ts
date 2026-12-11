import { describe, expect, it } from 'vitest';
import { archiveBlock, type ProcessFacts } from './archive.ts';

// Who can be archived (AIV-P2-140): every stage, an open interview, an undecided pack, a recorded decision, a closed job
// and an open request.
const app = (facts: Partial<ProcessFacts> = {}): ProcessFacts => ({
  jobTitle: 'Senior AI Engineer',
  jobOpen: true,
  stage: 'assessing',
  ongoingInterview: false,
  undecidedPack: false,
  openRequest: false,
  ...facts,
});
const live = { kind: 'process', jobTitle: 'Senior AI Engineer' };

describe('archiveBlock', () => {
  it.each(['new', 'first_pass_done', 'assessing', 'in_process', 'in_pool', 'withdrawn', 'not_advanced', 'removed'])(
    'lets a person at %s with nothing running be archived',
    (stage) => expect(archiveBlock([app({ stage })])).toBeNull(),
  );

  // SAFETY: mutation check: returned null for every person in archiveBlock -> these four tests failed
  it.each(['interview', 'round2_shortlist'])('refuses a person at %s on an open job, naming the job', (stage) =>
    expect(archiveBlock([app({ stage })])).toEqual(live),
  );

  it('refuses an interview not finished, and a pack with no recorded decision', () => {
    expect(archiveBlock([app({ ongoingInterview: true })])).toEqual(live);
    expect(archiveBlock([app({ undecidedPack: true })])).toEqual(live);
  });

  it('lets a recorded "Do not advance", or a removal from the job, end the process even with an interview still planned', () => {
    expect(archiveBlock([app({ stage: 'not_advanced', ongoingInterview: true })])).toBeNull();
    expect(archiveBlock([app({ stage: 'removed', ongoingInterview: true })])).toBeNull();
  });

  // SAFETY: mutation check: let the ended stage override the undecided pack in archiveBlock -> this test failed
  it('refuses a person not advanced who joined a later pack with no decision', () => {
    expect(archiveBlock([app({ stage: 'not_advanced', undecidedPack: true })])).toEqual(live);
  });

  it('ignores a closed job', () => {
    expect(archiveBlock([app({ jobOpen: false, stage: 'interview', ongoingInterview: true })])).toBeNull();
  });

  it('refuses an open evidence request on any job, after a live process', () => {
    expect(archiveBlock([app({ jobOpen: false, openRequest: true })])).toEqual({ kind: 'request' });
    expect(archiveBlock([app({ openRequest: true }), app({ jobTitle: 'QA', stage: 'interview' })])).toEqual({
      kind: 'process',
      jobTitle: 'QA',
    });
  });

  it('lets a person on no job be archived', () => expect(archiveBlock([])).toBeNull());
});
