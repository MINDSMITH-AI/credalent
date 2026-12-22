// "Job description" box with a drop zone (Pilot-JobNew artboard, AIV-P1-670). Deviations from the artboard: the drop zone is the
// shared FilePicker (a real, keyboard-reachable "Choose a PDF or Word file" button, the limits line, a slim dashed row
// where the artboard has one text line; the box is tall, min 20rem, so the description leads the page); a file that cannot be read gets one plain message with an icon and leaves the box as it was;
// the box keeps the text of the file and stays editable.
import { FieldError, FilePicker, Label, Textarea } from '@credalent/ui';

type Props = {
  id: string;
  name: string;
  defaultValue: string;
  placeholder: string;
  maxLength: number;
  /** Where the box's help sits, so a screen reader reads it with the box. */
  describedBy: string;
  /** Why the box has to be filled, once a draft was asked with it empty. */
  error?: string | null;
  labels: { label: string; drop: string; choose: string; limits: string; reading: string };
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
  error,
  labels,
  message,
  reading,
  onFile,
}: Props) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{labels.label}</Label>
      <Textarea
        id={id}
        name={name}
        rows={16}
        className="min-h-80"
        maxLength={maxLength}
        defaultValue={defaultValue}
        placeholder={placeholder}
        aria-describedby={error ? `${describedBy} ${id}-error` : describedBy}
        aria-invalid={error ? true : undefined}
      />
      {error && (
        <div role="alert">
          <FieldError id={`${id}-error`}>{error}</FieldError>
        </div>
      )}
      <FilePicker
        label={labels.choose}
        hint={labels.limits}
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        dropText={labels.drop}
        compact
        disabled={reading}
        status={reading ? labels.reading : null}
        error={message}
        onSelect={([file]) => file && onFile(file)}
      />
    </div>
  );
}
