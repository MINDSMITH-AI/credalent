// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JoinPage } from './JoinPage.tsx';
import { FirstSteps, JoinForm, SignInStep } from './JoinSteps.tsx';

// AIV-P2-217: the three steps of R-Join. Synthetic cast.
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
afterEach(cleanup);

const panel = {
  label: 'What you can do',
  title: 'As a recruiter you can',
  lines: ['Create jobs and add CVs', 'Request evidence and schedule interviews'],
  decide: 'People decide. Credalent only suggests, and never rejects anyone.',
};
const frame = (step: 1 | 2 | 3, children: React.ReactNode, title = 'Join Meridian Talent') => (
  <JoinPage
    wordmark="Credalent"
    step={step}
    stepLabel={`Step ${step} of 3`}
    title={title}
    lead="Meridian Talent invited you to Credalent as Recruiter."
    panel={panel}
  >
    {children}
  </JoinPage>
);
const labels = {
  email: 'Continue with email',
  google: 'Continue with Google',
  notExpecting: 'Not expecting this? Close the page. Nothing happens.',
};
const EMAIL_HREF = '/sign-in?next=%2Finvite%3Ftoken%3Dt';

describe('step one, not signed in', () => {
  // Scenario: Only methods that work.
  it('offers email and, where it is configured, Google, and never Microsoft', async () => {
    const start = vi.fn(async (_form: FormData) => {});
    const { container, rerender } = render(
      frame(
        1,
        <SignInStep emailHref={EMAIL_HREF} google={{ action: start, next: '/invite?token=t' }} labels={labels} />,
      ),
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Join Meridian Talent');
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    expect(screen.getByText('Meridian Talent invited you to Credalent as Recruiter.')).toBeTruthy();
    expect(screen.getByText(labels.notExpecting)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Continue with email' }).getAttribute('href')).toBe(EMAIL_HREF);
    expect(screen.queryByText(/Microsoft/)).toBeNull();
    // No address is on the page or in a link (AGENTS.md 1.2).
    expect(container.innerHTML).not.toContain('@');
    expect((await axe.run(container)).violations).toEqual([]);

    // Google posts where to come back to, and nothing about the person.
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect([...(start.mock.calls[0]?.[0] ?? new FormData()).entries()]).toEqual([
      ['next', '/invite?token=t'],
      ['method', 'google'],
    ]);

    rerender(frame(1, <SignInStep emailHref={EMAIL_HREF} google={null} labels={labels} />));
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Continue with email' })).toBeTruthy();
  });

  it('the keyboard reaches the logo, Google, then email, in that order', async () => {
    render(
      frame(1, <SignInStep emailHref={EMAIL_HREF} google={{ action: async () => {}, next: '/' }} labels={labels} />),
    );
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Credalent' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Continue with Google' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Continue with email' }));
  });

  it('the panel says what the role can do and who decides', () => {
    render(frame(1, null));
    const aside = within(screen.getByRole('complementary', { name: 'What you can do' }));
    expect(aside.getByRole('heading', { level: 2 }).textContent).toBe('As a recruiter you can');
    expect(aside.getAllByRole('listitem').map((item) => item.textContent)).toEqual(panel.lines);
    expect(aside.getByText('People decide. Credalent only suggests, and never rejects anyone.')).toBeTruthy();
  });
});

describe('step two, signed in as the invited address', () => {
  type FormProps = Omit<React.ComponentProps<typeof JoinForm>, 'name'> & { suggested?: string | null };
  /** The form with its name held as the page holds it; `suggested: null` is an account that has a name. */
  function Held({ suggested = '', ...props }: FormProps) {
    const [typed, setTyped] = useState(suggested ?? '');
    return (
      <JoinForm
        {...props}
        name={suggested === null ? null : { label: 'Your name', maxLength: 120, value: typed, onChange: setTyped }}
      />
    );
  }
  const form = (props: Partial<FormProps> = {}) =>
    frame(2, <Held action={() => {}} token="t" pending={false} error={null} label="Join Meridian Talent" {...props} />);

  // Scenario: Join.
  it('asks an account with no name for it, and posts it with the token', async () => {
    const action = vi.fn((_form: FormData) => {});
    const { container } = render(form({ action }));
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    const field = screen.getByRole('textbox', { name: 'Your name' });
    expect(field.getAttribute('maxlength')).toBe('120');
    expect(field.getAttribute('autocomplete')).toBe('name');
    expect((await axe.run(container)).violations).toEqual([]);
    const user = userEvent.setup();
    await user.type(field, 'Hana Nasser{Enter}');
    expect([...(action.mock.calls[0]?.[0] ?? new FormData()).entries()]).toEqual([
      ['token', 't'],
      ['name', 'Hana Nasser'],
    ]);
  });

  it('suggests the name the inviter typed, and asks nothing of an account that has a name', () => {
    const { rerender } = render(form({ suggested: 'Hana N' }));
    expect((screen.getByRole('textbox', { name: 'Your name' }) as HTMLInputElement).value).toBe('Hana N');
    rerender(form({ suggested: null }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Join Meridian Talent' })).toBeTruthy();
  });

  // React resets a form when its action answers, a refusal too: the name must stay as typed, not go back to the suggestion.
  it('keeps the name as typed when the form is reset after a refused join', async () => {
    const { container } = render(form({ suggested: 'Hana N' }));
    const field = screen.getByRole('textbox', { name: 'Your name' }) as HTMLInputElement;
    const user = userEvent.setup();
    await user.clear(field);
    await user.type(field, 'Hana Nasser');
    container.querySelector('form')?.reset();
    expect(field.value).toBe('Hana Nasser');
  });

  it('announces a refusal, and the button cannot be pressed twice while the join is sent', () => {
    const { rerender } = render(form({ error: 'Joining did not work. Try again.' }));
    expect(screen.getByRole('alert').textContent).toBe('Joining did not work. Try again.');
    rerender(form({ pending: true }));
    expect((screen.getByRole('button', { name: 'Join Meridian Talent' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('step three, "You are in"', () => {
  const steps = [
    { href: '/app/jobs', title: 'Look at your 4 jobs', hint: 'Meridian Talent' },
    { href: '/#why-trust-it', title: 'See how a score is made', hint: 'One minute' },
    { href: '/app/notifications', title: 'Choose how we tell you things', hint: 'Bell or email' },
  ];

  it('lists the first steps as links, in order, by keyboard after the logo', async () => {
    const { container } = render(frame(3, <FirstSteps steps={steps} />, 'You are in, Hana'));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('You are in, Hana');
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();
    const links = within(screen.getByRole('main')).getAllByRole('link').slice(1);
    expect(links.map((link) => [link.getAttribute('href'), link.querySelector('b')?.textContent])).toEqual(
      steps.map(({ href, title }) => [href, title]),
    );
    expect((await axe.run(container)).violations).toEqual([]);
    const user = userEvent.setup();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(links[0]);
  });
});
