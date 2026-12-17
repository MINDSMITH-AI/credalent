// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar } from './Avatar.tsx';
import { initials } from './initials.ts';

afterEach(cleanup);

describe('one initials rule (AIV-P1-519)', () => {
  it.each([
    ['Sara Al Qahtani', 'SQ'],
    ['Arjun Menon', 'AM'],
    ['huda al mansoori', 'HM'],
    ['Rana', 'R'],
    ['  Lina   Al-Haddad ', 'LA'],
    ['   ', ''],
  ])('%j gives %j', (name, expected) => expect(initials(name)).toBe(expected));
});

const avatar = (element: React.ReactElement) => render(element).container.firstElementChild as HTMLElement;

describe('Avatar', () => {
  it('is decorative beside the name, at 40, 64 or 96 px', () => {
    const standard = avatar(<Avatar name="Sara Al Qahtani" />);
    expect([standard.textContent, standard.getAttribute('aria-hidden')]).toEqual(['SQ', 'true']);
    expect(standard.className).toContain('size-10');
    expect(avatar(<Avatar name="Rana" size="lg" />).className).toContain('size-16');
    expect(avatar(<Avatar name="Rana" size="xl" />).className).toContain('size-24');
  });

  it('a blank name shows the person icon and no letters', () => {
    const blank = avatar(<Avatar name="  " />);
    expect(blank.textContent).toBe('');
    expect(blank.querySelector('svg')).not.toBeNull();
  });
});
