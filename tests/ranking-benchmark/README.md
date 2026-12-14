# Ranking benchmark

Synthetic jobs whose candidates a recruiter ranks by hand, so the pipeline's ranking can be compared with a person's (AIV-P1-543; the run is AIV-P1-545). Every person is invented ([personas](../../docs/00-product/personas.md)).

```
jobs/<job>/job.yaml                  description and approved rubric
jobs/<job>/sheet.md                  generated: the job and every candidate's materials, with a blank ranking table
jobs/<job>/ranking.yaml              the recruiter's ranking (added by the recruiter)
jobs/<job>/candidates/<name>/        cv.md, cv.pdf (generated), documents/, transcript.md, repo/ (engineering jobs)
```

After changing a source file, run `pnpm --filter @credalent/tests-ranking-benchmark build:set` and commit the result.

## Ranking (the recruiter)

Read `jobs/<job>/sheet.md` and nothing else about the job. **Commit `ranking.yaml` in its own commit before the app's result for that job exists**; git history is the proof. Candidates are the folder names; `ranking` is in your order, best first:

```yaml
reviewer: your-github-login
date: 2026-12-20
top3: [first-name, second-name, third-name]
ranking:
  - { candidate: first-name, reason: One line }
```

Never add labels, expected orders or hints about a candidate anywhere in this folder, its history or its pull requests.
