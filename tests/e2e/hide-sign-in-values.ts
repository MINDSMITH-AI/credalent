import type { Reporter, TestCase, TestError, TestResult, TestStep } from '@playwright/test/reporter';

// AIV-P1-748: the deployed runs' first reporter. It takes the recruiter's address and password out of what the next reporters (job log,
// HTML report, results.json) are given. Playwright titles a step `Fill "<value>"` with no option to leave the value out, and
// its call logs repeat the value, an element's `value` attribute and each address the page went to (the tenant's carries
// the email as login_hint). Every reporter is handed the same objects, in order, so changing them here reaches them all;
// deployed-config.test.mjs proves it on a produced report.
// shortcut: a browser log or a spec's own console output is not covered, extend it to onStdOut if a deployed spec prints.
const values = [process.env['E2E_RECRUITER_EMAIL'], process.env['E2E_RECRUITER_PASSWORD']]
  .map((value) => value?.trim() ?? '')
  .filter(Boolean)
  .flatMap((value) => [value, encodeURIComponent(value)])
  .toSorted((a, b) => b.length - a.length);
const typed = new RegExp(values.map((value) => RegExp.escape(value)).join('|') || '(?!)', 'gi');
// A whole query goes: it may hold the address cut short or encoded twice, and the sign-in's one-time code.
const query = /(https?:\/\/[^\s"'?#]+)[?#][^\s"']*/g;
const hide = (text: string) => text.replace(query, '$1?<hidden>').replace(typed, '<hidden>');

/** Every text of an error: its message, stack, value, snippet and cause. */
function hideIn(error: object | undefined) {
  for (const [key, value] of Object.entries(error ?? {})) {
    if (typeof value === 'string') Object.assign(error ?? {}, { [key]: hide(value) });
    else if (value && typeof value === 'object') hideIn(value);
  }
}

export default class HideSignInValues implements Reporter {
  onStepBegin(_test: TestCase, _result: TestResult, step: TestStep) {
    step.title = hide(step.title);
    if (step.subtitle) step.subtitle = hide(step.subtitle);
  }
  onStepEnd(_test: TestCase, _result: TestResult, step: TestStep) {
    hideIn(step.error);
  }
  onTestEnd(_test: TestCase, result: TestResult) {
    hideIn(result.errors);
    // The page snapshot of a failure: a filled password box shows its value there. It stays in test-results, never uploaded.
    result.attachments = result.attachments.filter((attachment) => attachment.name !== 'error-context');
  }
  onError(error: TestError) {
    hideIn(error);
  }
  printsToStdio() {
    return false;
  }
}
