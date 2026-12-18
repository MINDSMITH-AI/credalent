// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JobDescriptionBox } from './JobDescriptionBox.tsx';

afterEach(cleanup);

// AIV-P1-670: the one "Job description" box with its drop zone. Synthetic text only.
const labels = {
  label: 'Job description',
  drop: 'Or drop a PDF or Word file here',
  choose: 'Choose a PDF or Word file',
  limits: 'PDF or Word, up to 5 MB.',
  reading: 'Reading the file…',
};
const show = (over: Partial<Parameters<typeof JobDescriptionBox>[0]> = {}) => {
  const onFile = vi.fn();
  render(
    <JobDescriptionBox
      id="jd"
      name="description"
      defaultValue="Draft in progress"
      placeholder=""
      maxLength={20000}
      describedBy="hint"
      labels={labels}
      message={null}
      reading={false}
      onFile={onFile}
      {...over}
    />,
  );
  return onFile;
};
const file = new File(['x'], 'synthetic-job-description.pdf', { type: 'application/pdf' });

describe('Scenario Outline: Uploading a PDF or Word file fills the description box', () => {
  it('a dropped file goes to the reader, and the box keeps what it held until the text arrives', () => {
    const onFile = show();
    fireEvent.drop(screen.getByText(labels.drop).parentElement as HTMLElement, { dataTransfer: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
    expect((screen.getByLabelText('Job description') as HTMLTextAreaElement).value).toBe('Draft in progress');
  });

  it('the text stays editable', async () => {
    show();
    const box = screen.getByLabelText('Job description') as HTMLTextAreaElement;
    await userEvent.type(box, ' and more');
    expect(box.value).toBe('Draft in progress and more');
  });
});

describe('Scenario: The file chooser works from the keyboard', () => {
  it('tabs to "Choose a PDF or Word file" and Enter opens the chooser', async () => {
    const onFile = show();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: labels.choose }));
    await userEvent.keyboard('{Enter}');
    expect(click).toHaveBeenCalledOnce();
    // A chosen file reaches the reader like a dropped one.
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    await userEvent.upload(input, file);
    expect(onFile).toHaveBeenCalledWith(file);
    click.mockRestore();
  });

  it('the hidden file input is out of the tab order, so the button is its one keyboard way in', () => {
    show();
    expect(document.querySelector('input[type=file]')?.getAttribute('tabindex')).toBe('-1');
  });

  it('the button is described by the limits line', () => {
    show();
    const hint = screen.getByText(labels.limits);
    expect(screen.getByRole('button', { name: labels.choose }).getAttribute('aria-describedby')).toContain(hint.id);
  });
});

describe('Scenario Outline: A file Credalent cannot read leaves the box as it was', () => {
  it('shows the one plain message with an icon, and changes nothing in the box', () => {
    show({ message: 'We could not open this file. Paste the description instead.' });
    const line = screen.getByRole('alert');
    expect(line.textContent).toBe('We could not open this file. Paste the description instead.');
    expect(line.querySelector('svg')).toBeTruthy();
    expect((screen.getByLabelText('Job description') as HTMLTextAreaElement).value).toBe('Draft in progress');
  });

  it('while reading, the chooser is off and the line says so', () => {
    show({ reading: true });
    expect(screen.getByText('Reading the file…')).toBeTruthy();
    expect((screen.getByRole('button', { name: labels.choose }) as HTMLButtonElement).disabled).toBe(true);
  });
});
