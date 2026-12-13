// @vitest-environment jsdom
import { EvidenceHighlight } from '@credalent/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthPage } from './AuthPage.tsx';

// AIV-P1-516: the card on the ink panel names a synthetic person, says no "Sample" and highlights only cited words.
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
afterEach(cleanup);

const proof = {
  name: 'Hessa Al Mazrouei',
  role: 'QA Automation Engineer',
  backed: 72,
  upTo: 85,
  ringLabel: '72 of 100 backed by evidence · up to 85 if claims hold',
  unit: 'backed',
  upToLine: 'Up to 85 if the claim holds',
  unavailable: 'Score cannot be shown',
  evidence: (
    <EvidenceHighlight
      text="Wrote it: 412 of 460 commits."
      citations={[{ start: 10, end: 29, sourceId: 's' }]}
      markLabel="cited evidence"
      source="Evidence · commit history"
    />
  ),
};

describe('AuthPage', () => {
  it('draws the form first, the panel headline, the candidate card and one highlight', () => {
    render(
      <AuthPage
        wordmark="Credalent"
        panelLabel="Why Credalent"
        headline="A clearer view of every hire."
        points={['Nobody is rejected automatically.']}
        proof={proof}
        title="Welcome back"
        lead="Sign in to your workspace."
      >
        <button type="button">Continue with email</button>
      </AuthPage>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'A clearer view of every hire.' })).toBeTruthy();
    expect(screen.getByText(proof.name)).toBeTruthy();
    expect(screen.queryByText(/sample/i)).toBeNull();
    expect(screen.getByRole('img', { name: proof.ringLabel })).toBeTruthy();
    expect(document.querySelectorAll('mark')).toHaveLength(1);
    expect(screen.getByText('Nobody is rejected automatically.')).toBeTruthy();
  });

  it('names the ink panel as a landmark, so axe finds no content outside one', () => {
    render(
      <AuthPage
        wordmark="Credalent"
        panelLabel="Why Credalent"
        headline="Headline"
        points={[]}
        title="Title"
        lead="Lead"
      >
        <span />
      </AuthPage>,
    );
    expect(screen.getByRole('complementary', { name: 'Why Credalent' })).toBeTruthy();
  });

  it('leaves the card out where a page gives none (the candidate door)', () => {
    render(
      <AuthPage
        wordmark="Credalent"
        panelLabel="Why Credalent"
        headline="Headline"
        points={[]}
        title="Title"
        lead="Lead"
      >
        <span />
      </AuthPage>,
    );
    expect(screen.queryByText(proof.name)).toBeNull();
  });
});
