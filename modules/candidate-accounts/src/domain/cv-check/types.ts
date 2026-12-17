// What a reader hands the CV check, and what it answers (AIV-P3-010). The readability results carry ids, statuses,
// counts and page numbers only; the job match (AIV-P3-011) also quotes the CV back to whoever sent it. Neither is stored
// or logged (AGENTS.md 1.2).

/** One run of text on a PDF page, in points from the page's top left. */
export type TextBox = { x0: number; x1: number; y0: number; y1: number; text: string };

export type PageLayout = { width: number; height: number; boxes: TextBox[]; images: number };

export type CvExtraction = {
  kind: 'pdf' | 'docx';
  /** The file's own text in its own order: no OCR. */
  text: string;
  /** PDF only: the pages read. */
  pages: PageLayout[];
  /** PDF only: all pages, read or not. */
  pageCount: number | null;
  truncated: boolean;
  images: number;
  /** DOCX only, as are the three below. */
  columns: number;
  tables: number;
  textBoxText: string;
  /** Header and footer text. */
  marginText: string;
};

export type CheckStatus = 'pass' | 'warn' | 'fail';

export type CheckId =
  | 'text_layer'
  | 'garbled_glyphs'
  | 'text_coverage'
  | 'multi_column'
  | 'tables'
  | 'text_boxes'
  | 'header_footer_content'
  | 'images'
  | 'page_count'
  | 'contact_info'
  | 'section_headings'
  | 'dates'
  | 'date_order';

export type CvCheck = {
  id: CheckId;
  category: 'extraction' | 'layout' | 'content';
  severity: 'high' | 'medium' | 'low';
  status: CheckStatus;
  params: { count?: number; pages?: number[] };
};

export type CvRowId = 'contact' | 'dates' | 'images' | 'order';

/** `fix` is the check whose sentence the row shows; null when the row passes. */
export type CvRow = { id: CvRowId; fix: { id: CheckId; status: 'warn' | 'fail' } | null };

/** A published job's public words, and nothing else of it (AIV-P3-011). */
export type CvJob = {
  title: string;
  description: string | null;
  competencies: { name: string; candidateEvidence: string | null }[];
};

export type WritingRule = 'weak_opener' | 'no_outcome' | 'repeated_opener';

/** `excerpt` quotes the CV: for the visitor's own screen only. `word` and `count` come with a repeated opener. */
export type WritingFinding = { rule: WritingRule; excerpt: string; word?: string; count?: number };

export type CvJobMatch = {
  /** The job's words the CV does not use, in the job's order, at most ten. */
  missing: string[];
  /** Null when there is no line of English work to read. */
  writing: WritingFinding[] | null;
  /** 0 to 100, a reading aid for the candidate alone. */
  aid: number;
};

export type CvCheckResult = { checks: CvCheck[]; rows: CvRow[]; passed: number; match?: CvJobMatch };
