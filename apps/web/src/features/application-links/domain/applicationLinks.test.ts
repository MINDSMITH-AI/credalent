import { expect, it } from 'vitest';
import { applicationLinks } from './applicationLinks.ts';

it('builds the listing, direct and LinkedIn links from the configured origin and the slug only', () => {
  expect(applicationLinks('https://credalent.example/', 'senior-ai-engineer-x7k2')).toEqual({
    listing: 'https://credalent.example/jobs/senior-ai-engineer-x7k2',
    direct: 'https://credalent.example/jobs/senior-ai-engineer-x7k2/apply',
    linkedin: 'https://credalent.example/jobs/senior-ai-engineer-x7k2/apply?source=linkedin',
  });
});

it('has no links without an origin or a slug (pilot mode closes the site)', () => {
  expect(applicationLinks(undefined, 'a-b')).toBeNull();
  expect(applicationLinks('https://credalent.example', null)).toBeNull();
});

it('gives a job its link from its slug alone, listed or not (AIV-P1-669)', () => {
  expect(applicationLinks('https://credalent.example', 'data-analyst-x7k2')?.direct).toBe(
    'https://credalent.example/jobs/data-analyst-x7k2/apply',
  );
});
