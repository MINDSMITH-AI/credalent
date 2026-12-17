// What a reader hands the CV check, and what it answers (AIV-P3-010). Results carry ids, statuses, counts and page
// numbers only, never CV text (AGENTS.md 1.2).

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

export type CvCheckResult = { checks: CvCheck[]; rows: CvRow[]; passed: number };
