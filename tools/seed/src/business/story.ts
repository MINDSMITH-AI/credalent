// A year of invented business history that agrees with itself (AIV-P2-225). Pure and repeatable: the same last day and
// plan prices always give the same numbers. Money is integer fils (AED) before VAT.
import { createHash } from 'node:crypto';
import { COMPANY_NAMES, REQUESTS } from './cast.ts';

const DAY = 86_400_000;
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const daysFrom = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
/** 12:00 in the Gulf on `day`, `hours` later: the same calendar day in UTC and in Gulf time. */
export const noon = (day: string, hours = 0) => new Date(Date.parse(`${day}T08:00:00Z`) + hours * 3_600_000);

/** A stable id for a named example row. */
export function exampleId(name: string): string {
  const hex = createHash('sha256').update(`credalent.business-example.${name}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** mulberry32 over a named seed: never Math.random, so a rerun writes the same numbers. */
function random(name: string) {
  let a = Number.parseInt(exampleId(name).slice(0, 8), 16);
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  const pick = <T>(of: readonly T[]) => of[int(0, of.length - 1)] as T;
  return { next, int, pick };
}

const SOURCES = ['recruiter_share', 'search', 'linkedin', 'customer', 'partner', 'other'] as const;
type Source = (typeof SOURCES)[number];
const AUDIENCES = ['company', 'candidate'] as const;
export const PLUS_NET_MINOR = 4_667;

/** What the seed needs to know of a plan: its monthly price before VAT, seats in it and a further seat's price. */
export type Tier = { netMinor: number; included: number; extraMinor: number | null };
export type Event = { on: string; tier: number; seats: number } | { on: string; ends: true };
export type StoryCompany = {
  name: string;
  source: Source;
  /** The day it signed up, and first paid unless it is on a trial. */
  startsOn: string;
  /** The trial's last day, for a company that pays nothing yet. */
  trialEndsOn: string | null;
  tier: number;
  seats: number;
  /** Members besides the first admin. */
  recruiters: number;
  /** Plan and seat changes, then the end, in the order they happen. */
  events: Event[];
  /** UTC days of the last week on which its people ran work; none for a company that has gone quiet or left. */
  activeOn: string[];
};

const seatsFor = (tier: Tier, wanted: number) => (tier.extraMinor === null ? Math.min(wanted, tier.included) : wanted);

function companies(last: string, first: string, tiers: readonly Tier[]): StoryCompany[] {
  const rng = random('companies');
  const span = daysFrom(first, last);
  const tierAt = (i: number) => tiers[i] as Tier;
  return COMPANY_NAMES.map((name, i) => {
    // The last four signed up 2, 5, 8 and 11 days ago and are on their 14 days of trial.
    const trialDay = i >= COMPANY_NAMES.length - 4 ? 2 + (COMPANY_NAMES.length - 1 - i) * 3 : null;
    // The first fourteen open the year; the rest arrive across it, the last of them six days ago.
    const startsOn =
      trialDay === null
        ? addDays(first, i < 14 ? i * 2 : 30 + Math.floor(((i - 14) * (span - 36)) / 21))
        : addDays(last, -trialDay);
    const tier = i % 10 === 9 ? 2 : i % 3 === 0 ? 1 : 0;
    const seats = seatsFor(tierAt(tier), rng.int(3, tier === 0 ? 7 : 14));
    const events: Event[] = [];
    const room = daysFrom(startsOn, last) - 40;
    const later = () => addDays(startsOn, 30 + rng.int(0, room));
    const change = (to: number, wanted: number) => {
      const next = seatsFor(tierAt(to), wanted);
      if (to !== tier || next !== seats) events.push({ on: later(), tier: to, seats: next });
    };
    const left = room > 30 && i % 6 === 2;
    if (!left && room > 0 && i % 5 === 1) change(Math.min(tier + 1, 2), seats + rng.int(1, 4));
    if (!left && room > 0 && i % 9 === 3) change(Math.max(tier - 1, 0), Math.max(3, seats - 3));
    if (left) events.push({ on: later(), ends: true });
    // Every seventh has gone quiet.
    const quiet = left || i % 7 === 4;
    const activeOn = quiet ? [] : [0, 1, 2, 3, 4, 5, 6].filter((d) => d === 1 || rng.next() < 0.6);
    return {
      name,
      source: rng.pick(SOURCES),
      startsOn,
      trialEndsOn: trialDay === null ? null : addDays(startsOn, 14),
      tier,
      seats,
      recruiters: rng.int(0, 2),
      events: events.toSorted((a, b) => a.on.localeCompare(b.on)),
      activeOn: activeOn.map((d) => addDays(last, -d)).filter((day) => day >= startsOn),
    };
  });
}

/** What a company pays on `day`, as billing works it out. */
export function companyNet(company: StoryCompany, tiers: readonly Tier[], day: string): number {
  if (company.trialEndsOn || company.startsOn > day) return 0;
  let { tier, seats } = company;
  for (const event of company.events) {
    if (event.on > day) break;
    if ('ends' in event) return 0;
    ({ tier, seats } = event);
  }
  const { netMinor, included, extraMinor } = tiers[tier] as Tier;
  return netMinor + Math.max(0, seats - included) * (extraMinor ?? 0);
}

const REASONS = ['found_job', 'found_job', 'found_job', 'too_expensive', 'not_used', 'missing', 'other'] as const;

function plusMembers(last: string, first: string) {
  const rng = random('plus');
  const span = daysFrom(first, last);
  return Array.from({ length: 1_200 }, (_, i) => {
    // The square root puts more of them late in the year: it grew.
    const startedOn = addDays(first, Math.floor(Math.sqrt(rng.next()) * span));
    const end = addDays(startedOn, rng.int(30, 150));
    const left = rng.next() < 0.35 && end <= last;
    return {
      id: exampleId(`plus.${i}`),
      startedOn,
      endedOn: left ? end : null,
      netMinor: PLUS_NET_MINOR,
      leaveReason: left ? rng.pick(REASONS) : null,
    };
  });
}

const BACKGROUND: Record<Source, number> = {
  recruiter_share: 3,
  search: 14,
  linkedin: 9,
  customer: 2,
  partner: 2,
  other: 4,
};

/** Every day's counts. Each new company and Plus member is one of that day's sign-ups, so joins never exceed them. */
function visitDays(
  last: string,
  first: string,
  joined: readonly StoryCompany[],
  plus: readonly { startedOn: string }[],
) {
  const rng = random('visits');
  const joins = new Map<string, number>();
  const join = (key: string) => joins.set(key, (joins.get(key) ?? 0) + 1);
  for (const c of joined) join(`${c.startsOn}.company.${c.source}`);
  plus.forEach((m, i) => join(`${m.startedOn}.candidate.${SOURCES[i % SOURCES.length]}`));
  return Array.from({ length: daysFrom(first, last) + 1 }, (_, i) => addDays(first, i)).flatMap((day) =>
    AUDIENCES.flatMap((audience) =>
      SOURCES.map((source) => {
        const visits = BACKGROUND[source] * (audience === 'company' ? 2 : 9) + rng.int(0, 6);
        const signUps =
          (joins.get(`${day}.${audience}.${source}`) ?? 0) +
          (audience === 'company' ? Number(rng.next() < 0.06) : Math.floor(visits / 40));
        return { day, audience, source, signUps, visits: Math.max(visits, signUps) };
      }),
    ),
  );
}

const monthsBetween = (first: string, last: string) => {
  const months: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1))
    if (months.at(-1) !== day.slice(0, 7)) months.push(day.slice(0, 7));
  return months;
};
const hundreds = (minor: number) => Math.round(minor / 10_000) * 10_000;

/** Costs, cash, spend and goals: the bank balance moves by exactly each month's sales less its costs. */
function books(
  last: string,
  first: string,
  all: readonly StoryCompany[],
  tiers: readonly Tier[],
  plus: ReturnType<typeof plusMembers>,
) {
  const rng = random('books');
  let bank = 60_000_000;
  return monthsBetween(first, last).map((month, i) => {
    const [year = 0, m = 1] = month.split('-').map(Number);
    const end = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
    const day = end < last ? end : last;
    const sales =
      all.reduce((total, c) => total + companyNet(c, tiers, day), 0) +
      plus.filter((p) => p.startedOn <= day && (p.endedOn === null || p.endedOn > day)).length * PLUS_NET_MINOR;
    const marketing = 900_000 + i * 60_000 + rng.int(0, 100_000);
    const costs = {
      aiCloud: 300_000 + Math.round(sales * 0.08),
      cardFees: Math.round(sales * 0.025),
      support: 800_000 + rng.int(0, 60_000),
      product: 4_200_000 + rng.int(0, 200_000),
      marketing,
      office: 500_000 + rng.int(0, 40_000),
    };
    const profit = sales - Object.values(costs).reduce((a, b) => a + b, 0);
    bank += profit;
    // Some months reach their goals and some miss, so a person sees both.
    const reach = i % 3 === 2 ? 0.98 : 1.05;
    return {
      month,
      costs,
      bankMinor: bank,
      spend: {
        linkedin: Math.floor(marketing * 0.5),
        search: Math.floor(marketing * 0.3),
        partner: Math.floor(marketing * 0.1),
      },
      goals: {
        salesMinor: hundreds(sales * reach),
        profitMinor: hundreds(profit + Math.abs(profit) * 0.1),
        newCompanies: 3,
        lostCompanies: 1,
      },
    };
  });
}

function supportRequests(last: string, all: readonly StoryCompany[]) {
  const rng = random('support');
  return Array.from({ length: 240 }, (_, i) => {
    const company = rng.int(0, all.length - 1);
    const of = all[company] as StoryCompany;
    const ended = of.events.find((e) => 'ends' in e)?.on;
    const until = addDays(ended ?? last, -1);
    const from = of.startsOn < until ? of.startsOn : until;
    // More of them late in the year, as there are more customers.
    const day = addDays(from, Math.floor(Math.sqrt(rng.next()) * daysFrom(from, until)));
    const createdAt = noon(day, rng.int(-3, 3));
    const kind = rng.pick(REQUESTS);
    const stuck = rng.pick(['stuck', 'slow', 'no_hurry', 'no_hurry'] as const);
    // Only the last few days have open ones: a queue somebody can work.
    const recent = daysFrom(day, last) <= 6;
    const answered = !recent || rng.next() < 0.5;
    const hours = rng.next() < 0.85 ? rng.next() * 0.9 : 4 + rng.int(0, 30);
    const answeredAt = new Date(createdAt.getTime() + Math.round(hours * 3_600_000));
    const limit = noon(last, -12);
    const at = answeredAt < limit ? answeredAt : limit;
    const done = !recent && answered;
    const closing = new Date(at.getTime() + rng.int(1, 3) * DAY);
    const roll = rng.next();
    return {
      id: exampleId(`request.${i}`),
      company,
      subject: kind.subject,
      title: kind.title,
      text: kind.text,
      stuck,
      createdAt,
      answeredAt: answered ? at : null,
      replies: rng.next() < 0.78 ? 1 : 2,
      closedAt: done ? (closing < limit ? closing : limit) : null,
      rating: done && rng.next() < 0.65 ? (roll < 0.7 ? 'great' : roll < 0.9 ? 'fine' : 'poor') : null,
      /** Which of the support team answers. */
      answerer: rng.int(0, 2),
    } as const;
  });
}

/** The history ending on `last`, a Gulf day: twelve calendar months, the last one still running. */
export function businessStory(last: string, tiers: readonly Tier[]) {
  const [year = 0, month = 1] = last.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 10);
  const all = companies(last, first, tiers);
  const plus = plusMembers(last, first);
  return {
    companies: all,
    plus,
    visits: visitDays(last, first, all, plus),
    months: books(last, first, all, tiers, plus),
    requests: supportRequests(last, all),
  };
}
