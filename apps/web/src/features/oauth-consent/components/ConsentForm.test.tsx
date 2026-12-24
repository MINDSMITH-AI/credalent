// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConsentForm } from './ConsentForm.tsx';

// AIV-P1-417: the consent form shows the warning, the client's host, one workspace and what the client may do.
afterEach(cleanup);

const checked = (name: RegExp | string) => screen.getByRole<HTMLInputElement>('radio', { name }).checked;

const labels = {
  warning: 'Only continue if you just started this in Test client.',
  clientHost: 'It identifies itself as client.credalent.example.',
  signedInAs: 'Signed in as ap@example.com',
  useAnother: 'Use another account',
  workspace: 'Which workspace it can use',
  scope: 'What Test client may do',
  read: 'Read only.',
  write: 'Read, and prepare changes you confirm.',
  canTitle: 'Test client can',
  can: ['Read jobs'],
  cannotTitle: 'Test client cannot',
  cannot: ['Decide'],
  region: 'Region note',
  allow: 'Allow',
  cancel: 'Cancel',
};

describe('ConsentForm', () => {
  it('Scenario: The consent page shows scope, workspace and a warning; read only and the active one preselected', async () => {
    const { container } = render(
      <ConsentForm
        fields={{ client_id: 'c', started: '1.stamp' }}
        action={vi.fn()}
        switchAccount={vi.fn()}
        workspaces={[
          { id: 'w1', name: 'Northwind' },
          { id: 'w2', name: 'Bluebird' },
        ]}
        activeWorkspace="w2"
        labels={labels}
      />,
    );
    expect(screen.getByText(labels.warning)).toBeTruthy();
    expect(screen.getByText(labels.clientHost)).toBeTruthy();
    expect(checked(/^Read only\./)).toBe(true);
    expect(checked(/^Read, and prepare changes/)).toBe(false);
    expect(checked('Bluebird')).toBe(true);
    expect(checked('Northwind')).toBe(false);
    // The start stamp goes back with both forms.
    expect(container.querySelectorAll('input[type="hidden"][name="started"]')).toHaveLength(2);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });
});
