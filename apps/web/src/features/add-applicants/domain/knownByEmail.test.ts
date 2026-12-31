import { describe, expect, it } from 'vitest';
import { besideReferee, emailsIn } from '@credalent/evidence';
import { isOwner, opensWith } from './knownByEmail.ts';

// AIV-P1-782: what a CV's text says about whose it is. Synthetic cast and @example.com addresses.
describe('emailsIn', () => {
  it('finds each address once, whatever its case and what stands around it', () => {
    expect(
      emailsIn("Email:Arjun.Menon@example.com, (arjun.menon@example.com). mailto:o'neil+jobs@mail.example.com;"),
    ).toEqual(['arjun.menon@example.com', "o'neil+jobs@mail.example.com"]);
    expect(emailsIn('Handle @arjun, version 1.2 @ Dune Logistics')).toEqual([]);
  });

  it('leaves out what is too long to be an address', () => {
    expect(emailsIn(`a@${'b.'.repeat(200)}com arjun.menon@example.com`)).toEqual(['arjun.menon@example.com']);
  });
});

describe('opensWith: where a CV names its owner', () => {
  it.each([
    ['ARJUN MENON, Platform engineer', 'Arjun Menon', true],
    ['  Curriculum vitae\nArjun Menon, Engineering Manager', 'Arjun Menon', true],
    ['José Álvarez-Ruiz', 'Jose Alvarez Ruiz', true],
    ['Omar Alsuwaidi', 'Omar Al Suwaidi', true],
    ['سارة القحطاني', 'سارة القحطاني', true],
    ['Arjun worked with R. Menon', 'Arjun Menon', false],
    // The address is not the name: it would prove itself.
    ['Priya Nair arjun.menon@example.com', 'Arjun Menon', false],
    // Whole words only: "Li" is not in "reliable", nor "Ann Lee" in a word the opening cuts.
    ['A reliable engineer', 'Li', false],
    [`${'x'.repeat(192)} Ann Leeson`, 'Ann Lee', false],
    ['Unnamed applicant', 'Unnamed applicant', false],
    // SAFETY: mutation check: dropped the split at REFEREE -> this case failed
    ['Priya Nair\nReferee: Arjun Menon', 'Arjun Menon', false],
    // SAFETY: mutation check: read the whole part, not its opening -> this case failed
    [`Priya Nair\n${'Built payment systems. '.repeat(10)}I worked with Arjun Menon`, 'Arjun Menon', false],
  ])('%j · %s: %s', (text, name, expected) => {
    expect(opensWith(text, name)).toBe(expected);
  });
});

const cv = (body: string, margin = '', boxes = '') => ({ body, boxes, margin });
describe('isOwner: Arjun Menon, whose one address the CV holds', () => {
  const at = 'arjun.menon@example.com';
  it.each([
    // SAFETY: mutation check: read the three parts as one text -> the first two cases failed
    [
      'his header, over a body ending in references',
      cv('Engineer\nReferences available on request', `Arjun Menon ${at}`),
      true,
    ],
    ['his text box, likewise', cv('Arjun Menon\nReferences available on request', '', at), true],
    ['his title is Site Supervisor', cv(`Arjun Menon, Site Supervisor, ${at}`), true],
    ['his title is Line Manager', cv(`Arjun Menon\nLine manager\n${at}`), true],
    ['a header he prepared', cv('Priya Nair\nEngineer', `Prepared by Arjun Menon, ${at}`), false],
    ['a CV he submitted', cv(`Priya Nair\nSubmitted by Arjun Menon ${at}`), false],
    ['he managed her', cv(`Priya Nair, Engineer, managed by Arjun Menon (${at})`), false],
    ['her supervisor', cv(`Priya Nair\nSupervisor: Arjun Menon, ${at}`), false],
    ['her line manager', cv(`Priya Nair\nLine manager : Arjun Menon, ${at}`), false],
    ['supervised by him', cv(`Priya Nair\nSupervised by Arjun Menon, ${at}`), false],
  ])('%s', (_, text, owner) => {
    expect(isOwner(text, at, 'Arjun Menon')).toBe(owner);
  });
});

describe('besideReferee', () => {
  it.each([
    ['Arjun Menon\narjun.menon@example.com\nPlatform engineer', false],
    ['References\nArjun Menon, Dune Logistics\nArjun.Menon@example.com', true],
    ['arjun.menon@example.com (reporting to)', true],
    ['Emergency contact: Arjun Menon, arjun.menon@example.com', true],
    ['Next of kin\nArjun Menon\narjun.menon@example.com', true],
    [`arjun.menon@example.com ${'x '.repeat(200)} Referee: arjun.menon@example.com`, true],
    [`arjun.menon@example.com ${'x '.repeat(200)} References on request`, false],
  ])('%j: %s', (text, expected) => {
    expect(besideReferee(text, 'arjun.menon@example.com')).toBe(expected);
  });
});

const long = (unit: string) => unit.repeat(Math.ceil(300_000 / unit.length));
// SAFETY: mutation check: the address pattern unbounded, as it was -> the first case took over 10 s and this failed
describe('a hostile text is read in linear time, on the thread every request shares', () => {
  it.each([
    ['one unbroken run', long('a')],
    ['a run of label dots', `a@${long('b.')}`],
    ['a run after an @', `a@${long('b')}`],
    ['nothing but @', long('a@')],
    ['lone combining marks', long('\u0301 ')],
    ['one-letter words', long('a ')],
    ['one address again and again', long('a@b.co ')],
    ['white space', long(' ')],
  ])('%s', (_, text) => {
    const from = performance.now();
    emailsIn(text);
    opensWith(text, 'Arjun Menon');
    besideReferee(text, 'a@b.co');
    expect(performance.now() - from).toBeLessThan(1_000);
  });
});
