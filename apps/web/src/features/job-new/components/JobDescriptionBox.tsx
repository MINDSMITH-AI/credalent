// "Job description" box with a drop zone (Pilot-JobNew artboard, AIV-P1-670). Deviations from the artboard: the drop target
// also has a real, keyboard-reachable "Choose a PDF or Word file" button (the artboard draws the line only); a file that
// cannot be read gets one plain message and leaves the box as it was; the box keeps the text of the file and stays editable.
import { Button, Label, Textarea } from '@credalent/ui';
import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';

type Props = {
  id: string;
  name: string;
  defaultValue: string;
  placeholder: string;
  maxLength: number;
  /** Where the box's help sits, so a screen reader reads it with the box. */
  describedBy: string;
  labels: { label: string; drop: string; choose: string; reading: string };
  /** One plain sentence when the last file could not be read; null otherwise. */
  message: string | null;
  reading: boolean;
  onFile: (file: File) => void;
};

/** The description's one box: paste text, or drop or choose a PDF or Word file, whose text then fills it. */
export function JobDescriptionBox({
  id,
  name,
  defaultValue,
  placeholder,
  maxLength,
  describedBy,
  labels,
  message,
  reading,
  onFile,
}: Props) {
  const chooser = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{labels.label}</Label>
      <Textarea
        id={id}
        name={name}
        rows={10}
        maxLength={maxLength}
        defaultValue={defaultValue}
        placeholder={placeholder}
        aria-describedby={`${describedBy}${message ? ` ${id}-message` : ''}`}
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (file) onFile(file);
        }}
        className={`flex flex-wrap items-center gap-3 rounded-control border border-dashed px-3 py-2 text-meta text-text-2 ${over ? 'border-action bg-brand-subtle' : 'border-border'}`}
      >
        <Upload aria-hidden="true" className="size-3.5" />
        <span>{reading ? labels.reading : labels.drop}</span>
        <Button size="compact" disabled={reading} onClick={() => chooser.current?.click()}>
          {labels.choose}
        </Button>
        {/* Out of the tab order: the button above is the keyboard's way to it. */}
        <input
          ref={chooser}
          type="file"
          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onFile(file);
          }}
        />
      </div>
      {message && (
        <p id={`${id}-message`} role="alert" className="text-meta font-bold text-err-text">
          {message}
        </p>
      )}
    </div>
  );
}
