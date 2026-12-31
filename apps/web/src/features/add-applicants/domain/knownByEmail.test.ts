import { describe, expect, it } from 'vitest';
import { emailsIn, namesPerson } from './knownByEmail.ts';

// AIV-P1-782: what a CV's text says about whose it is. Synthetic cast and @example.com addresses.
describe('emailsIn', () => {
  it('finds each address once, whatever its case and what stands around it', () => {
    expect(
      emailsIn("Email:Arjun.Menon@example.com, (arjun.menon@example.com). mailto:o'neil+jobs@mail.example.com;"),
    ).toEqual(['arjun.menon@example.com', "o'neil+jobs@mail.example.com"]);
    expect(emailsIn('Handle @arjun, version 1.2 @ Dune Logistics')).toEqual([]);
  });
});

describe('namesPerson', () => {
  it.each([
    ['ARJUN MENON, Platform engineer', 'Arjun Menon', true],
    ['José Álvarez-Ruiz', 'Jose Alvarez Ruiz', true],
    ['Omar Alsuwaidi', 'Omar Al Suwaidi', true],
    ['سارة القحطاني', 'سارة القحطاني', true],
    ['Arjun worked with R. Menon', 'Arjun Menon', false],
    // The address is not the name: it would prove itself.
    ['Priya Nair arjun.menon@example.com', 'Arjun Menon', false],
    // Whole words only: "Li" is not in "reliable".
    ['A reliable engineer', 'Li', false],
    ['Unnamed applicant', 'Unnamed applicant', false],
  ])('%s · %s: %s', (text, name, expected) => {
    expect(namesPerson(text, name)).toBe(expected);
  });
});
