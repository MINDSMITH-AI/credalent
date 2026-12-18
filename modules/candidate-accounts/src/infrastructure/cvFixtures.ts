// Synthetic CV files for the reader and check tests (the persona cast only). Never imported by the module.
import { pdf, type Line } from '@credalent/documents/fixtures';

export { docx, paragraph, pdf } from '@credalent/documents/fixtures';
export type { Line, Page } from '@credalent/documents/fixtures';

const column = (x: number, lines: string[], from = 780): Line[] => lines.map((line, i) => [x, from - i * 16, line]);

export const contactLines = ['Sara Al Qahtani', 'sara@example.com', '+44 7700 900123'];
export const experienceLines = [
  'Experience',
  'Senior AI Engineer, Example Retail',
  '2023 - Present',
  'Cut cost per request by 40%',
  'AI Engineer, Northwind',
  '2020 - 2023',
  'Built an evaluation set of common refund questions',
  'Led the move of the search service to a new index',
  'Wrote the on-call guide for the assistant team',
  'Education',
  'BSc Computer Science, 2016 - 2020',
];

/** Contact details and skills in a sidebar on the left, the work on the right. */
export const twoColumnCv = () =>
  pdf([
    {
      lines: [
        ...column(40, [...contactLines, 'Skills', 'Python', 'Retrieval', 'Evaluation', 'TypeScript']),
        ...column(250, experienceLines),
      ],
    },
  ]);

export const oneColumnCv = () =>
  pdf([{ lines: column(60, [...contactLines, ...experienceLines, 'Skills', 'Python']) }]);
