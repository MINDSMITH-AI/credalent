import { describe, expect, it } from 'vitest';
import { fileTitle } from './fileTitle.ts';

// AIV-P1-705: a waiting CV's row is titled by what its file name says of the job, never of the person. Synthetic cast.
const JOB = 'QA Automation Engineer';

describe('fileTitle', () => {
  // SAFETY: mutation check: returned the file's base name unstripped -> every row here failed
  it.each([
    'Fatima_Al_Hammadi_+971501234567_fatima@example.com.pdf',
    'fatima-al-hammadi-cv.pdf',
    'CV Fatima AL HAMMADI 050 123 4567.docx',
    'fatima.alhammadi@example.com.pdf',
    'FatimaAlHammadiCV.pdf',
    'سيرة فاطمة الحمادي.pdf',
    'cv.pdf',
    '.pdf',
    '',
  ])('leaves nothing of "%s"', (name) => {
    expect(fileTitle(name, JOB)).toBeNull();
  });

  it.each([
    ['Fatima_Al_Hammadi_QA_Engineer_CV.pdf', JOB, 'QA Engineer CV'],
    ['qa-automation-engineer_fatima@example.com_0501234567.pdf', JOB, 'qa automation engineer'],
    // A name part the job's title holds too is still left out.
    ['Nurse_Al_Hammadi.pdf', 'Nurse, Al Ain', 'Nurse'],
  ])('keeps only the job and "CV" of "%s"', (name, job, title) => {
    expect(fileTitle(name, job)).toBe(title);
  });
});
