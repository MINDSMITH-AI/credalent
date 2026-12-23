'use client';

import { useTranslations } from '@credalent/i18n/react';
import { FilePicker } from '@credalent/ui';
import { CheckSummary, CvFileRow, summariseCheck } from '@/features/add-applicants';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const ignore = () => undefined;

const check = summariseCheck(sample.checkRows);

/**
 * The file picker (AIV-P0-016) at rest, uploading and refused, with its product copy from packages/i18n, and the Add CVs
 * dialog's check before adding (AIV-P1-102), whose clean uploads this harness cannot store.
 */
export function UploadSection() {
  const t = useTranslations('files');
  const ta = useTranslations('addApplicants');
  return (
    <Section id="upload" title={sample.sections.upload}>
      <State title={sample.uploadStates.resting}>
        <FilePicker label={t('upload')} hint={t('limits.evidence')} accept=".pdf,.png" onSelect={ignore} />
      </State>
      <State title={sample.uploadStates.uploading}>
        <FilePicker
          label={t('uploadCv')}
          hint={t('limits.cv')}
          accept=".pdf,.docx"
          onSelect={ignore}
          disabled
          progress={40}
          status={t('uploading', { percent: 40 })}
        />
      </State>
      <State title={sample.uploadStates.refused}>
        <FilePicker
          label={t('upload')}
          hint={t('limits.evidence')}
          accept=".pdf,.png"
          onSelect={ignore}
          error={t('notAccepted')}
        />
      </State>
      <State title={sample.uploadStates.multiple}>
        <FilePicker
          zone
          dropText={ta('drop')}
          label={ta('choose')}
          hint={ta('limits', { max: 1000 })}
          accept=".pdf,.docx,.zip"
          onSelect={ignore}
          multiple
          folder={{ label: ta('chooseFolder'), onSelect: ignore }}
        />
      </State>
      <State title={sample.uploadStates.check}>
        <ul
          aria-label={ta('files', { count: sample.checkRows.length })}
          className="flex flex-col gap-2 text-body text-text"
        >
          {sample.checkRows.map((row) => (
            <CvFileRow key={row.key} row={row} repeat={check.repeats.has(row.key)} />
          ))}
        </ul>
        <CheckSummary check={check} checking={false} />
      </State>
    </Section>
  );
}
