import { createAssessmentHandlers } from '@credalent/assessment/composition';
import { createPackSummaryHandlers } from '@credalent/decisions/composition';
import type { Handler } from '@credalent/db/consumer';
import {
  createFileReadHandlers,
  createLinkReadHandler,
  createProfileExpansionHandler,
  createRepositoryRefreshHandler,
} from '@credalent/evidence/composition';
import { createSheetImportHandler } from '@credalent/intake/composition';
import { createGuideHandlers, createSummaryHandlers } from '@credalent/interviews/composition';
import { createCatalogueEvalHandler } from '@credalent/jobs/composition';
import { expect, it } from 'vitest';

// AIV-P1-552: the handlers that call a model, GitHub, a page or Blob storage while they hold their transaction. Built
// with stand-in ports: nothing runs. One converted to `steps` (AIV-P1-422) loses its mark and its line here.
const config = new Proxy({}, { get: () => ({ endpoint: 'https://documents.credalent.example' }) }) as never;

// SAFETY: mutation check: removed `holdsWhileCalling` from evidence.link.read -> this test failed
it('every handler that calls outside while holding a connection takes a slot first', () => {
  const handlers = [
    createAssessmentHandlers(config),
    createSummaryHandlers(config),
    createGuideHandlers(config),
    createPackSummaryHandlers(config),
    createSheetImportHandler(config),
    createCatalogueEvalHandler(config),
    createFileReadHandlers(config),
    createLinkReadHandler(config),
    createProfileExpansionHandler(config),
    createRepositoryRefreshHandler(config),
  ].flat() as Handler<unknown>[];
  const marked = handlers.filter((h) => h.holdsWhileCalling).map((h) => h.consumer);
  expect(marked.toSorted()).toEqual([
    'assessment.contradiction-resolved',
    'assessment.evidence-mapped',
    'assessment.evidence-recorded',
    'assessment.rubric-approved',
    'decisions.pack.summarise',
    'decisions.pack.summarise-added',
    'evidence.document.read',
    'evidence.file_clean',
    'evidence.github.profile-expand',
    'evidence.link.read',
    'evidence.repository.refresh-stale',
    'intake.sheet-import',
    'interviews.guide.generate',
    'interviews.summary.analyse',
    'jobs.catalogue.eval',
  ]);
});
