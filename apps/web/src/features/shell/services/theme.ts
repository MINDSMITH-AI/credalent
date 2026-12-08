'use server';

import { cookies } from 'next/headers';
import { publicEntry } from '@/server/publicEntry';
import { parseTheme, themeCookie } from '../domain/shell.ts';

const oneYear = 60 * 60 * 24 * 365;

// shortcut: the theme lives in a browser cookie, not on the member; moves to the user settings with sign-in (AIV-P0-010).
export const setTheme = publicEntry(
  "sets only the caller's own theme cookie; the value is parsed to light, dark or system (cookie removed)",
  async (theme: unknown) => {
    const choice = parseTheme(theme);
    const jar = await cookies();
    // System is the absence of a choice: the cookie goes, so nothing is kept about the person.
    if (choice === 'system') {
      jar.delete(themeCookie);
      return; // nothing else: the cookie jar is not serialisable as an action result
    }
    jar.set(themeCookie, choice, {
      path: '/',
      maxAge: oneYear,
      sameSite: 'lax',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
    });
  },
);
