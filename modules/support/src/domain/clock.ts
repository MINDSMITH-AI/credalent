// The support clock (ADR-028 point 10): Monday to Friday 09:00 to 18:00 Gulf time (Asia/Dubai).
// shortcut: public holidays count as working days, add a calendar when customers complain.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Asia/Dubai is UTC+4 all year (no daylight saving), so a fixed offset is exact. */
const OFFSET = 4 * HOUR;
const OPENS = 9 * HOUR;
const CLOSES = 18 * HOUR;

/** "Local" milliseconds: UTC methods on them read the Dubai wall clock. */
const local = (at: Date) => at.getTime() + OFFSET;
const dayStart = (ms: number) => Math.floor(ms / DAY) * DAY;
const isWorkday = (day: number) => new Date(day).getUTCDay() % 6 !== 0;

/** The first support moment `minutes` of support time after `from`. */
export function addSupportMinutes(from: Date, minutes: number): Date {
  let left = minutes * 60_000;
  let at = local(from);
  for (let day = dayStart(at); ; day += DAY) {
    if (!isWorkday(day)) continue;
    at = Math.max(at, day + OPENS);
    const open = Math.max(0, day + CLOSES - at);
    if (open && left <= open) return new Date(at + left - OFFSET);
    left -= open;
  }
}

/** Support minutes from `from` to `to`, rounded down; 0 when `to` is not after `from`. */
export function supportMinutesBetween(from: Date, to: Date): number {
  const [start, end] = [local(from), local(to)];
  let total = 0;
  for (let day = dayStart(start); day < end; day += DAY)
    if (isWorkday(day)) total += Math.max(0, Math.min(end, day + CLOSES) - Math.max(start, day + OPENS));
  return Math.floor(total / 60_000);
}

/** Support minutes left until `due`; negative once it has passed. */
export const supportMinutesLeft = (now: Date, due: Date): number =>
  due >= now ? supportMinutesBetween(now, due) : -supportMinutesBetween(due, now);

/** Support minutes left when a request with no answer is near its due time (AIV-P2-231, a default). */
const NEAR_DUE_MINUTES = 60;
/** When a request created at `created` came, or comes, near its due time: at once for one due in an hour. */
export const nearDueAt = (created: Date, due: Date): Date =>
  addSupportMinutes(created, Math.max(0, supportMinutesBetween(created, due) - NEAR_DUE_MINUTES));

/** The instant the Dubai calendar day, or month, of `now` began. */
export const gulfDayStart = (now: Date) => new Date(dayStart(local(now)) - OFFSET);
export const gulfMonthStart = (now: Date) => {
  const at = new Date(local(now));
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth()) - OFFSET);
};
