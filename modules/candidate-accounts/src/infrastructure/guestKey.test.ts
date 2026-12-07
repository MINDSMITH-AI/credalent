import { expect, it } from 'vitest';
import { z } from 'zod';
import { guestKey } from './guestKey.ts';

it('is one version 8 UUID per address, whatever its case or spaces', () => {
  const key = guestKey('priya.nair@example.com');
  expect(z.uuid({ version: 'v8' }).parse(key)).toBe(key);
  expect(guestKey(' Priya.Nair@Example.com ')).toBe(key);
  expect(guestKey('priya.nair2@example.com')).not.toBe(key);
});
