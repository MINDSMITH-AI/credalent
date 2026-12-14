'use server';

import { cookies } from 'next/headers';
import { publicEntry } from '@/server/publicEntry';
import { agentHiddenCookie } from '../domain/shell.ts';

// A browser cookie, as the theme is, so the server draws the hidden strip as hidden and it never flashes in.
export const setAgentHidden = publicEntry(
  "sets only the caller's own assistant-strip flag; the value is read as a boolean",
  async (hidden: unknown) => {
    const jar = await cookies();
    if (hidden !== true) {
      jar.delete(agentHiddenCookie);
      return;
    }
    jar.set(agentHiddenCookie, '1', {
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
      sameSite: 'lax',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
    });
  },
);
