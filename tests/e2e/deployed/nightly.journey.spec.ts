import { test } from '@playwright/test';
import { addJobWithApprovedRubric, expectRanked, importCvsAndWait } from './steps.ts';

// AIV-P1-123: the nightly pilot journey on the test environment: a fresh "Senior AI Engineer", its drafted competencies
// approved, five synthetic CVs taken in, assessed by the real model, and a ranked list of five. It asserts no fixed
// figure: the scores come from live AI calls, so only the shape is checked (each row states its backed score and what
// holds "if claims hold", AGENTS.md 1.6). Its jobs stay in the recruiter's workspace until the next reseed.

test('nightly pilot journey: add a job, approve its rubric, import 5 CVs, a ranked list of 5 @journey', async ({
  page,
}) => {
  test.setTimeout(25 * 60_000);
  const jobPath = await addJobWithApprovedRubric(page, `Senior AI Engineer (nightly ${new Date().toISOString()})`);
  await importCvsAndWait(page, jobPath, 5, 15 * 60_000);
  await expectRanked(page, jobPath, 5);
});
