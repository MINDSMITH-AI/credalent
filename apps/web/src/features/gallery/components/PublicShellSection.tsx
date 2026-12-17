'use client';

import { Label, Logo, PublicFooter, PublicHeader, Select } from '@credalent/ui';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const p = sample.publicShell;

/** The one logo (with and without a suffix, on an ink panel), the public header and the public footer (AIV-P1-334). */
export function PublicShellSection() {
  return (
    <Section id="public-shell" title={sample.sections.publicShell}>
      <State title={p.suffix}>
        <div className="flex flex-wrap items-center gap-8">
          <Logo wordmark={p.brand} />
          <Logo wordmark={p.brand} suffix={p.suffix} />
          <Logo wordmark={p.brand} suffix={p.suffix} stacked />
          <div data-theme="dark" className="rounded-card bg-surface p-4 text-text">
            <Logo wordmark={p.brand} />
          </div>
        </div>
      </State>
      <State title={p.headerTitle}>
        <PublicHeader
          columnClassName={p.column}
          logo={
            <a href="#public-shell" className="inline-flex min-h-11 items-center">
              <Logo wordmark={p.brand} suffix={p.suffix} />
            </a>
          }
          menuLabel={p.menu}
          navLabel={p.nav}
        >
          {p.links.map((link) => (
            <a
              key={link}
              href="#public-shell"
              className="inline-flex min-h-11 items-center text-text-2 hover:text-text"
            >
              {link}
            </a>
          ))}
        </PublicHeader>
      </State>
      <State title={p.footerTitle}>
        <PublicFooter
          columnClassName={p.column}
          copyright={p.copyright}
          residency={p.residency}
          navLabel={p.footerNav}
          links={p.footerLinks.map((label) => ({ label, href: '#public-shell' }))}
          themeControl={
            <div className="flex items-center gap-2">
              <Label htmlFor="gallery-theme" className="font-normal text-text-2">
                {p.theme}
              </Label>
              <Select id="gallery-theme" defaultValue={p.themeOptions[0]} className="w-32">
                {p.themeOptions.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </Select>
            </div>
          }
        />
      </State>
    </Section>
  );
}
