/**
 * The Gulf calendar day of `at`, `YYYY-MM-DD`: what billing and trial days are counted on (ADR-023 point 23). UTC+4 all
 * year, so a fixed offset is exact. A day starts at `${day}T00:00:00+04:00`.
 */
export const gulfDay = (at: Date): string => new Date(at.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);
