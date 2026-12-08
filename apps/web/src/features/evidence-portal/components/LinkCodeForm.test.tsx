// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LinkCodeModel } from '@/features/candidate-applications/domain/linkCode.ts';
import { LinkCodeForm } from './LinkCodeForm.tsx';

// AIV-P1-409: the code form under the portal's thanks when the signed-in account's email was not on file.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const model = (over: Partial<LinkCodeModel> = {}): LinkCodeModel => ({
  code: '',
  onCode: vi.fn(),
  result: null,
  onSubmit: vi.fn(),
  ...over,
});
const show = (m: LinkCodeModel, refused = false) =>
  render(
    <IntlProvider {...intl}>
      <LinkCodeForm model={m} refused={refused} />
    </IntlProvider>,
  );

describe('LinkCodeForm', () => {
  it('says a code went to the address on file, never naming it, and submits the typed code', () => {
    const m = model();
    show(m);
    screen.getByText('This request was sent to a different email. We emailed a code to the address on file.');
    fireEvent.change(screen.getByLabelText('Code from the email'), { target: { value: '123456' } });
    expect(m.onCode).toHaveBeenCalledWith('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Add to my applications' }));
    expect(m.onSubmit).toHaveBeenCalled();
  });

  it('shows a wrong code in words, and the link once made', () => {
    show(model({ result: 'wrong' }));
    screen.getByText('That code is not right. Check the email and try again.');
    expect(screen.getByLabelText('Code from the email').getAttribute('aria-invalid')).toBe('true');
    cleanup();
    show(model({ result: 'linked' }));
    screen.getByText('Added to My applications.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers no code when none could be sent', () => {
    show(model(), true);
    screen.getByText('This request was sent to a different email, so it was not added to your applications.');
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
