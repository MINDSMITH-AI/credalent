import { z } from 'zod';

// AIV-P1-312: the candidate chooses one of the offered interview times, at /pick/[token]. Pure.

/** What the button posts: the link's token, checked by the interviews module, and the chosen time. */
export const pickSchema = z.strictObject({ token: z.string().max(100), at: z.iso.datetime() });

/** The page as the browser gets it: the job, the round and the times (ISO). Nobody is named. */
export type PickView = {
  jobTitle: string;
  round: number;
  roundName: string | null;
  minutes: number;
  /** The workspace's time zone, which the times are shown in (AIV-P1-449). */
  timeZone: string;
  times: { at: string; gone: boolean }[];
};

export type PickLoad = { status: 'open'; page: PickView } | { status: 'gone' | 'limited' };

/** `taken`: that time has gone, with the times as they are now. `gone`: the link is not open, whatever the reason. */
export type PickResult =
  { status: 'booked'; at: string } | { status: 'taken'; page: PickView } | { status: 'gone' | 'limited' | 'failed' };

export type PickModel = {
  page: PickView;
  chosen: string;
  onChoose: (at: string) => void;
  onBook: () => void;
  pending: boolean;
  result: PickResult | null;
  /** The button was pressed with no time chosen. */
  missing: boolean;
};
