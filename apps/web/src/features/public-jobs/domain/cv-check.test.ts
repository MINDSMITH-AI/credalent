import { it, expect } from 'vitest';
import { checkWording } from './cv-check.ts';

it('matches whole words, ignores connectors and distinguishes programming languages', () => {
  expect(
    checkWording('Python and C++ with production tooling', [
      { name: 'Python in production' },
      { name: 'C# and Java' },
      { name: 'C++' },
      { name: 'Product' },
    ]),
  ).toEqual([['python', 'production'], [], ['c++'], []]);
});

it('returns only public terms, never private CV wording', () => {
  expect(checkWording('Private example تعليم', [{ name: 'تعليم' }])).toEqual([['تعليم']]);
});

it('does not match on a generic word alone (AIV-P1-802)', () => {
  const skills = [{ name: 'Experience in payments or regulated industry' }, { name: 'Text evaluation sets' }];
  expect(checkWording('Experience with a system of text sets', skills)).toEqual([[], []]);
  expect(checkWording('Experience with payments', skills)).toEqual([['payments'], []]);
});
