import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilePicker } from './FilePicker.tsx';

const pdfNamed = (name: string) => new File(['%PDF'], name, { type: 'application/pdf' });
const props = { label: 'Upload a file', hint: 'PDF, image or document, up to 20 MB.', accept: '.pdf,.png' };

describe('FilePicker', () => {
  it('is a real button described by the limits, opening a file input that filters by accept', async () => {
    const onSelect = vi.fn();
    const { container } = render(<FilePicker {...props} onSelect={onSelect} />);
    const button = screen.getByRole('button', { name: 'Upload a file' });
    expect(button).toHaveProperty('type', 'button');
    expect(screen.getByText(props.hint).id).toBe(button.getAttribute('aria-describedby'));
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe('.pdf,.png');
    const file = new File(['%PDF'], 'eval-set-sample.pdf', { type: 'application/pdf' });
    await userEvent.upload(input, file);
    expect(onSelect).toHaveBeenCalledWith([file]);
    expect(input.value).toBe('');
    expect(input.multiple).toBe(false);
  });

  it('compact keeps the drop zone and its button in one slim row', () => {
    const { container } = render(<FilePicker {...props} dropText="Or drop a file here" compact onSelect={vi.fn()} />);
    expect(screen.getByText('Or drop a file here')).toBeTruthy();
    expect(container.firstElementChild?.className).toContain('py-3');
    expect(container.firstElementChild?.className).not.toContain('p-8');
  });

  it('with multiple, hands over every file of one pick in order (AIV-P1-165)', async () => {
    const onSelect = vi.fn();
    const { container } = render(<FilePicker {...props} multiple onSelect={onSelect} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    const files = ['cv-a.pdf', 'cv-b.pdf'].map((name) => new File(['%PDF'], name, { type: 'application/pdf' }));
    await userEvent.upload(input, files);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(files);
  });

  it('announces progress and status, and ties an error to the button', () => {
    render(
      <FilePicker
        {...props}
        onSelect={() => undefined}
        progress={40}
        status="Uploading… 40%"
        error="We cannot use this file. Try a different file."
      />,
    );
    expect(screen.getByRole('progressbar', { name: 'Uploading… 40%' })).toHaveProperty('value', 40);
    expect(screen.getByRole('status').textContent).toBe('Uploading… 40%');
    const error = screen.getByText('We cannot use this file. Try a different file.');
    expect(error.className).toContain('text-err-text');
    expect(screen.getByRole('button').getAttribute('aria-describedby')).toContain(error.id);
    expect(error.getAttribute('role')).toBe('alert');
  });

  it('with dropText, takes the first dropped file; a drop does nothing while disabled (AIV-P1-376)', () => {
    const onSelect = vi.fn();
    const { container, rerender } = render(<FilePicker {...props} dropText="Drag it here, or" onSelect={onSelect} />);
    const zone = container.firstElementChild as HTMLElement;
    fireEvent.drop(zone, { dataTransfer: { files: [pdfNamed('a.pdf'), pdfNamed('b.pdf')] } });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ name: 'a.pdf' })]);
    rerender(<FilePicker {...props} dropText="Drag it here, or" disabled onSelect={onSelect} />);
    fireEvent.drop(zone, { dataTransfer: { files: [pdfNamed('c.pdf')] } });
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('shows the selected file with a Remove button', () => {
    const onRemove = vi.fn();
    render(
      <FilePicker
        {...props}
        onSelect={() => undefined}
        selected={{ name: 'cv.pdf', size: '2.4 MB', removeText: 'Remove', removeLabel: 'Remove cv.pdf', onRemove }}
      />,
    );
    expect(screen.getByText('2.4 MB')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove cv.pdf' }));
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('a drop zone is the .cr-drop box: centred column, 32 px padding, 1.5 px dashed field border; a plain picker is not', async () => {
    const { container, rerender } = render(<FilePicker {...props} onSelect={() => undefined} />);
    expect((container.firstElementChild as HTMLElement).className).not.toContain('border-dashed');
    rerender(<FilePicker {...props} dropText="Drag your CV here, or" onSelect={() => undefined} />);
    const zone = container.firstElementChild as HTMLElement;
    for (const c of [
      'flex-col',
      'items-center',
      'p-8',
      'border-drop',
      'border-dashed',
      'border-field-border',
      'rounded-card',
      'bg-surface',
      'text-center',
    ])
      expect(zone.className).toContain(c);
    // The button stays on the keyboard path and opens the dialog.
    const click = vi.spyOn(container.querySelector('input[type="file"]') as HTMLInputElement, 'click');
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Upload a file' }));
    await userEvent.keyboard('{Enter}');
    expect(click).toHaveBeenCalled();
  });
});

describe('the file-import zone', () => {
  it('draws its label as a link in the sentence, described by the limits, and takes several dropped files', async () => {
    const onSelect = vi.fn();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    render(
      <FilePicker
        zone
        multiple
        dropText="Drop CVs here or"
        label="browse files"
        hint="PDF or Word"
        accept=".pdf"
        onSelect={onSelect}
      />,
    );
    const link = screen.getByRole('button', { name: 'browse files' });
    expect(document.getElementById(link.getAttribute('aria-describedby') ?? '')?.textContent).toBe('PDF or Word');
    link.click();
    expect(click).toHaveBeenCalled();
    const files = [new File(['a'], 'a.pdf'), new File(['b'], 'b.pdf')];
    fireEvent.drop(screen.getByText('Drop CVs here or'), { dataTransfer: { files } });
    expect(onSelect).toHaveBeenCalledWith(files);
    click.mockRestore();
  });
});

// AIV-P2-166
const file = (name: string) => new File(['x'], name);
/** The platform's directory entries, as a drop gives them: a folder is read a batch at a time until an empty one. */
const fileEntry = (path: string) => ({
  isFile: true,
  isDirectory: false,
  fullPath: path,
  file: (done: (f: File) => void) => done(file(path.slice(path.lastIndexOf('/') + 1))),
});
const folderEntry = (...batches: unknown[][]) => ({
  isFile: false,
  isDirectory: true,
  createReader: () => ({ readEntries: (done: (e: unknown[]) => void) => done(batches.shift() ?? []) }),
});
const show = () => {
  const onSelect = vi.fn();
  const onFolder = vi.fn();
  const { container } = render(
    <FilePicker
      {...props}
      dropText="Drop here or"
      multiple
      onSelect={onSelect}
      folder={{ label: 'Choose a folder', onSelect: onFolder }}
    />,
  );
  const drop = (entries: unknown[], files: File[] = []) =>
    fireEvent.drop(container.firstElementChild as Element, {
      dataTransfer: { files, items: entries.map((entry) => ({ webkitGetAsEntry: () => entry })) },
    });
  return { drop, onSelect, onFolder };
};

describe('FilePicker with a folder', () => {
  it('a dropped folder is walked through its subfolders, batch after batch', async () => {
    const { drop, onSelect, onFolder } = show();
    drop([folderEntry([fileEntry('/cvs/a.pdf')], [folderEntry([fileEntry('/cvs/sub/b.docx')])])]);
    await waitFor(() => expect(onFolder).toHaveBeenCalled());
    const [files] = onFolder.mock.calls[0] as [{ path: string }[]];
    expect(files.map((f) => f.path)).toEqual(['cvs/a.pdf', 'cvs/sub/b.docx']);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('dropped files without a folder go as files', () => {
    const { drop, onSelect, onFolder } = show();
    const cv = file('a.pdf');
    drop([fileEntry('/a.pdf')], [cv]);
    expect(onSelect).toHaveBeenCalledWith([cv]);
    expect(onFolder).not.toHaveBeenCalled();
  });

  it('a folder that cannot be read gives null', async () => {
    const { drop, onFolder } = show();
    const reader = { readEntries: (_: unknown, fail: (e: Error) => void) => fail(new Error('denied')) };
    drop([{ isDirectory: true, createReader: () => reader }]);
    await waitFor(() => expect(onFolder).toHaveBeenCalledWith(null));
  });
});
