import { useState, type RefObject } from 'react';
import type { LeftOut, Picked, PickRefusal } from '../domain/pickCvs.ts';

/**
 * What the picks of one dialog session left out or refused (AIV-P2-166), how many CVs were over the list's limit, and
 * how many zips or folders are still being opened.
 */
export function useCvPickNotes(session: RefObject<number>) {
  const [over, setOver] = useState(0);
  const [leftOut, setLeftOut] = useState<LeftOut[]>([]);
  const [pickErrors, setPickErrors] = useState<PickRefusal[]>([]);
  // How many picks are still being opened.
  const [opening, setOpening] = useState(0);
  /** A new pick: what the last one left out or refused goes. */
  const newPick = () => {
    setOver(0);
    setLeftOut([]);
    setPickErrors([]);
  };
  return {
    over,
    leftOut,
    pickErrors,
    opening: opening > 0,
    newPick,
    reset() {
      newPick();
      setOpening(0);
    },
    addOver: (left: number) => setOver((n) => n + left),
    /** What a zip or folder left out, and why it was refused, if it was. */
    note(picked: Picked, name: string) {
      setLeftOut((before) => [...before, ...picked.leftOut]);
      const { error: why } = picked;
      if (why) setPickErrors((before) => [...before, { name, error: why }]);
    },
    /** Hands over what a zip or folder held once it is read, unless the dialog closed or the page was left meanwhile. */
    whenRead<T>(reading: Promise<T>, use: (value: T) => void, failed?: () => void) {
      const mine = session.current;
      const settle = (then: () => void) => {
        if (session.current !== mine) return;
        setOpening((n) => n - 1);
        then();
      };
      setOpening((n) => n + 1);
      void reading.then(
        (value) => settle(() => use(value)),
        () => settle(() => failed?.()),
      );
    },
  };
}
