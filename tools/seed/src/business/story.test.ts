import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { companyEmail, COMPANY_NAMES, TEAM } from './cast.ts';
import { businessStory, companyNet, type Tier } from './story.ts';

const TIERS: Tier[] = [145_000, 395_000, 950_000].map((netMinor, i) => ({
  netMinor,
  included: [5, 15, 40][i] as number,
  extraMinor: 15_000,
}));
const story = businessStory('2026-12-26', TIERS);

it('every invented name is a listed persona and every email is @example.com', () => {
  const personas = readFileSync(new URL('../../../../docs/00-product/personas.md', import.meta.url), 'utf8');
  for (const name of [...COMPANY_NAMES, ...TEAM.map((m) => m.name)]) expect(personas).toContain(name);
  const emails = [
    ...TEAM.map((m) => m.email),
    ...story.companies.flatMap((c) =>
      Array.from({ length: c.recruiters + 1 }, (_, seat) => companyEmail(c.name, seat)),
    ),
  ];
  expect(new Set(emails).size).toBe(emails.length);
  for (const email of emails) expect(email).toMatch(/^[a-z0-9.-]+@example\.com$/);
});

it('is the same on every run of the same day', () => {
  expect(businessStory('2026-12-26', TIERS)).toEqual(story);
});

it('tells a story that agrees with itself, in any month it ends', () => {
  for (const last of ['2026-12-26', '2027-01-01', '2027-03-31']) {
    const s = businessStory(last, TIERS);
    expect(s.months).toHaveLength(12);
    expect(s.months.at(-1)?.month).toBe(last.slice(0, 7));
    expect(s.visits.every((v) => v.signUps <= v.visits && v.day <= last)).toBe(true);
    for (const { month, costs, spend } of s.months) {
      expect(Object.values(spend).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(costs.marketing);
      const signUps = s.visits
        .filter((v) => v.audience === 'company' && v.day.startsWith(month))
        .reduce((total, v) => total + v.signUps, 0);
      expect(s.companies.filter((c) => c.startsOn.startsWith(month)).length).toBeLessThanOrEqual(signUps);
    }
    expect(s.plus.every((p) => p.startedOn <= last && (p.endedOn === null || p.endedOn > p.startedOn))).toBe(true);
    for (const c of s.companies) {
      expect(c.startsOn <= last).toBe(true);
      expect(c.events.every((e) => e.on > c.startsOn && e.on <= last)).toBe(true);
    }
    expect(s.requests.every((r) => r.createdAt.toISOString().slice(0, 10) < last)).toBe(true);
    expect(s.requests.every((r) => !r.closedAt || (r.answeredAt && r.closedAt >= r.answeredAt))).toBe(true);
  }
});

it('has companies that grew, shrank, left and went quiet', () => {
  const change = story.companies.flatMap((c) =>
    c.events.map((e) => companyNet(c, TIERS, e.on) - companyNet(c, TIERS, c.startsOn)),
  );
  expect(change.some((d) => d > 0)).toBe(true);
  expect(change.some((d) => d < 0)).toBe(true);
  expect(story.companies.filter((c) => c.events.some((e) => 'ends' in e)).length).toBeGreaterThan(2);
  expect(story.companies.filter((c) => c.activeOn.length === 0).length).toBeGreaterThan(5);
  const trials = story.companies.filter((c) => c.trialEndsOn);
  expect(trials.map((c) => c.trialEndsOn)).toEqual(['2026-12-29', '2027-01-01', '2027-01-04', '2027-01-07']);
  expect(trials.every((c) => c.events.length === 0 && companyNet(c, TIERS, '2026-12-26') === 0)).toBe(true);
});
