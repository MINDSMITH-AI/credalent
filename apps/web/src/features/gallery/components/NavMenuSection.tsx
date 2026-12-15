'use client';

import { Logo, NavMenu } from '@credalent/ui';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const m = sample.navMenu;

/** The shared site-header menu (AIV-P1-360): collapsed behind "Menu" below 1024 px, inline from 1024 px up. */
export function NavMenuSection() {
  return (
    <Section id="navmenu" title={sample.sections.navMenu}>
      <State title={m.menu}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border py-3">
          <Logo wordmark={m.brand} />
          <NavMenu menuLabel={m.menu} navLabel={m.nav} className="lg:flex-1">
            <ul className="flex flex-col lg:flex-row lg:gap-x-4">
              {m.links.map((link) => (
                <li key={link}>
                  <a
                    href="#navmenu"
                    className="inline-flex min-h-11 items-center px-1.5 font-normal text-text-2 hover:text-text"
                  >
                    {link}
                  </a>
                </li>
              ))}
            </ul>
          </NavMenu>
        </div>
      </State>
    </Section>
  );
}
