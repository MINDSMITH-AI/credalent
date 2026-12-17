import { CV_LIMIT, CV_ROLE_LIMIT, CV_SKILL_LIMIT } from './cv.ts';
import { INTERVIEW_SUMMARY_LIMIT, SCORECARD_FINDING_LIMIT } from './evidence.ts';
import { CV_LINK_LIMIT } from './link.ts';
import { ANSWER_LINK_LIMIT, CLAIM_LIMIT, GRADE_LIMIT, OWN_ACCOUNT_LIMIT, SECOND_SOURCE_LIMIT } from './mapping.ts';
import {
  AUTHORSHIP_LIMIT,
  MAINTAINER_MERGED_LIMIT,
  MERGED_PULL_REQUEST_LIMIT,
  NO_LOGIN_LIMIT,
  TEST_FILE_LIMIT,
} from './repository.ts';

/**
 * The limit sentences Credalent's own code writes, as the evidence profile shows them. A model-mapped item carries a
 * sentence a model wrote after reading the candidate's file (`MappedLink.limit`), which can echo it: only these may
 * leave Credalent in a tool result to a chat (ADR-021 point 1, no verbatim excerpts).
 * shortcut: the reference, scorecard-note and portal-note limits live in `application/`, so they read as the fixed "see
 * the profile" sentence in a chat; move them into `domain/` and list them here when recruiters miss their own words.
 */
export const FIXED_LIMITS: ReadonlySet<string> = new Set([
  // A repository with no login on file is read with both (`repositoryRead`).
  `${NO_LOGIN_LIMIT} ${AUTHORSHIP_LIMIT}`,
  CLAIM_LIMIT,
  OWN_ACCOUNT_LIMIT,
  ANSWER_LINK_LIMIT,
  SECOND_SOURCE_LIMIT,
  GRADE_LIMIT,
  CV_LIMIT,
  CV_SKILL_LIMIT,
  CV_ROLE_LIMIT,
  CV_LINK_LIMIT,
  INTERVIEW_SUMMARY_LIMIT,
  SCORECARD_FINDING_LIMIT,
  NO_LOGIN_LIMIT,
  AUTHORSHIP_LIMIT,
  TEST_FILE_LIMIT,
  MERGED_PULL_REQUEST_LIMIT,
  MAINTAINER_MERGED_LIMIT,
]);
