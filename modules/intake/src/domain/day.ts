/**
 * The instant the day containing `now` began in `timeZone` (an IANA name).
 * shortcut: uses the offset at `now`, so on a daylight-saving change day the start can be an hour off; the workspace
 * zones (UAE, KSA) have none, use a zone library if one that does is offered.
 */
export function dayStart(now: Date, timeZone: string): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(now)
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>;
  const midnight = Date.UTC(parts.year, parts.month - 1, parts.day);
  const wall = midnight + ((parts.hour * 60 + parts.minute) * 60 + parts.second) * 1000;
  return new Date(midnight - (wall - (now.getTime() - now.getUTCMilliseconds())));
}
