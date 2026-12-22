'use client';

import { useId, useRef, useState, type DragEvent, type Ref } from 'react';
import { Button } from './Button.tsx';
import { cx } from './cx.ts';
import { UploadIcon } from './UploadIcon.tsx';

// AIV-P0-016: the upload control of the Portal ("Upload a file", "PDF, image or document, up to 20 MB.") and CApply
// ("Upload CV", "PDF or Word, up to 10 MB.") artboards: a secondary button with the upload icon and the limits beside it.
// Deviations from the artboards, which draw only the resting state:
// - the progress bar, the status line and the error line are not drawn there; they follow the Field error style
//   (err-text with an icon and words) and DESIGN.md's rule that status colour always travels with an icon and a word;
// - `zone` is the file-import dialog's drop area (owner's mock, 20 Dec 2026): icon, "Drop X here or browse files", limits;
// - drag and drop and a selected-file row are opt-in (AIV-P1-376): `dropText` turns the control into a drop zone and
//   `selected` shows the chosen file with Remove; without them it is the artboards' button only;
// - `folder` (AIV-P2-166), drawn by no artboard, adds a "Choose a folder" button and takes a dropped folder.

export type FolderFile = { file: File; path: string };

export type FilePickerProps = {
  /** The button's words, e.g. "Upload a file". */
  label: string;
  /** The limits, e.g. "PDF, image or document, up to 20 MB."; the button is described by it. */
  hint: string;
  /** The input's `accept`, e.g. ".pdf,.docx". The server checks again: this only filters the browser's dialog. */
  accept: string;
  /** The chosen files: one, or with `multiple` every file of one pick, in the order the browser gives them. */
  onSelect: (files: File[]) => void;
  /** Several files in one pick (AIV-P1-165, Add CVs). */
  multiple?: boolean;
  disabled?: boolean;
  /** The button, for a caller that returns focus to it when a dialog the pick opened closes. */
  buttonRef?: Ref<HTMLButtonElement>;
  /** 0 to 100 while uploading, otherwise null. */
  progress?: number | null;
  /** Announced politely: "Uploading… 40%", "Checking the file…", "Uploaded." */
  status?: string | null;
  /** The size, type or scan refusal, e.g. "We cannot use this file." */
  error?: string | null;
  /** Makes the control a drop zone and says so, e.g. "Drag your CV here, or". Only the first dropped file is used unless `multiple`. */
  dropText?: string;
  /**
   * Also a whole folder (AIV-P2-166): a second button, and with `dropText` a dropped folder. Each file comes with its
   * path from the folder's name down, handed over while still being read; a rejection means it could not be.
   */
  folder?: { label: string; onSelect: (reading: Promise<FolderFile[]>) => void };
  /** With `dropText`: the file-import dialog's large zone, with `label` as the link inside the sentence. */
  zone?: boolean;
  /** With `dropText`: one slim row (words, button, limits) instead of the tall centred zone, for a form where the file is secondary. */
  compact?: boolean;
  /** The chosen file, shown with a Remove button; `size`, `removeText` ("Remove") and `removeLabel` ("Remove cv.pdf") are already worded. */
  selected?: { name: string; size: string; removeText: string; removeLabel: string; onRemove: () => void } | null;
};

function CloudUploadIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-10 text-action-text"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M7 18a4.5 4.5 0 0 1-.6-8.96 5.75 5.75 0 0 1 11.2 0A4.5 4.5 0 0 1 17 18" />
      <path d="M12 20v-8m-3.5 3L12 11.5 15.5 15" />
    </svg>
  );
}

// A dropped folder is walked no further than this; the caller refuses a pick this large.
const WALK_LIMIT = 10_001;

/** The files of dropped entries, folders walked, through the platform's directory entries. */
async function walk(entries: FileSystemEntry[], found: FolderFile[] = []): Promise<FolderFile[]> {
  for (const entry of entries) {
    if (found.length >= WALK_LIMIT) break;
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      found.push({ file, path: entry.fullPath.slice(1) });
      continue;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // A folder is read a batch at a time, until an empty one.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (batch.length === 0 || found.length >= WALK_LIMIT) break;
      await walk(batch, found);
    }
  }
  return found;
}

/** A real button opening the browser's file dialog; a native file input keeps its accessibility and mobile pickers. */
export function FilePicker({
  label,
  hint,
  accept,
  onSelect,
  multiple,
  disabled,
  buttonRef,
  progress,
  status,
  error,
  dropText,
  compact,
  zone,
  selected,
  folder,
}: FilePickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const id = useId();
  const [over, setOver] = useState(false);
  const drop = dropText
    ? {
        onDragOver: (event: DragEvent) => {
          event.preventDefault();
          if (!disabled) setOver(true);
        },
        // Leaving onto a child fires dragleave too; only clear when the pointer leaves the zone itself.
        onDragLeave: (event: DragEvent) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
        },
        onDrop: (event: DragEvent) => {
          event.preventDefault();
          setOver(false);
          if (disabled) return;
          // Read now: the drop's items are gone after this handler returns.
          const entries = folder
            ? [...(event.dataTransfer.items ?? [])].flatMap((item) => item.webkitGetAsEntry?.() ?? [])
            : [];
          if (folder && entries.some((entry) => entry.isDirectory)) {
            folder.onSelect(walk(entries));
            return;
          }
          const files = [...event.dataTransfer.files];
          if (files.length > 0) onSelect(multiple ? files : files.slice(0, 1));
        },
      }
    : {};
  const described = error ? `${id}-hint ${id}-error` : `${id}-hint`;
  const open = () => input.current?.click();
  return (
    <div
      {...drop}
      className={
        dropText
          ? // .cr-drop: centred column, 32 px padding, 1.5 px dashed field border, card radius.
            `flex flex-col items-center ${zone ? 'gap-1' : 'gap-2'} rounded-card border-drop border-dashed text-center ${compact ? 'px-4 py-3' : zone ? 'px-6 py-5' : 'p-8'} ${over ? 'border-text bg-surface-subtle' : 'border-field-border bg-surface'}`
          : 'flex flex-col gap-2'
      }
    >
      {zone && <CloudUploadIcon />}
      <div
        className={cx(
          'flex flex-wrap items-center gap-y-1',
          dropText && 'justify-center',
          zone ? 'gap-x-1.5' : 'gap-x-3',
        )}
      >
        {dropText && <span className={cx('text-body text-text', zone && 'font-bold')}>{dropText}</span>}
        {zone ? (
          // A link in the sentence, not a button shape: no Button variant draws that.
          <button
            type="button"
            ref={buttonRef}
            disabled={disabled}
            aria-describedby={described}
            onClick={open}
            className="-my-2 min-h-11 cursor-pointer text-body font-bold text-action-text underline underline-offset-3 disabled:cursor-not-allowed disabled:text-text-3"
          >
            {label}
          </button>
        ) : (
          <Button ref={buttonRef} disabled={disabled} aria-describedby={described} onClick={open}>
            <UploadIcon />
            {label}
          </Button>
        )}
        <span id={`${id}-hint`} className={cx('text-meta text-text-2', zone && 'basis-full')}>
          {hint}
        </span>
        <input
          ref={input}
          type="file"
          accept={accept}
          multiple={multiple}
          hidden
          tabIndex={-1}
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])];
            // Cleared, so choosing the same file again after an error fires again.
            event.currentTarget.value = '';
            if (files.length > 0) onSelect(files);
          }}
        />
      </div>
      {folder && (
        <>
          <Button disabled={disabled} aria-describedby={described} onClick={() => folderInput.current?.click()}>
            <UploadIcon />
            {folder.label}
          </Button>
          <input
            ref={folderInput}
            type="file"
            // Not in React's types; every current browser supports it.
            {...{ webkitdirectory: '' }}
            multiple
            hidden
            tabIndex={-1}
            onChange={(event) => {
              const files = [...(event.currentTarget.files ?? [])];
              event.currentTarget.value = '';
              if (files.length > 0)
                folder.onSelect(
                  Promise.resolve(files.map((file) => ({ file, path: file.webkitRelativePath || file.name }))),
                );
            }}
          />
        </>
      )}
      {selected && (
        <div className="flex flex-wrap items-center gap-3 text-body text-text">
          <span className="min-w-0 break-all font-bold">{selected.name}</span>
          <span className="text-meta text-text-2">{selected.size}</span>
          <Button variant="ghost" aria-label={selected.removeLabel} onClick={selected.onRemove}>
            {selected.removeText}
          </Button>
        </div>
      )}
      {typeof progress === 'number' && (
        <progress value={progress} max={100} aria-label={status ?? label} className="h-1 w-full max-w-80 accent-text" />
      )}
      {/* <output> carries the status role, so the line is announced politely. */}
      <output className="block text-meta text-text-2 empty:hidden">{status}</output>
      {error && (
        <p id={`${id}-error`} role="alert" className="flex items-center gap-1.5 text-meta text-err-text">
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="size-4 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <circle cx="8" cy="8" r="6.25" />
            <path d="M8 4.75v3.75M8 10.75v.5" strokeLinecap="round" />
          </svg>
          {error}
        </p>
      )}
    </div>
  );
}
