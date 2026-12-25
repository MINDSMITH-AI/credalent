# GitHub security settings

What must be switched on for `MINDSMITH-AI/credalent`, how to check it, and the one known gap. The settings are the owner's to change; an agent reads them and reports a difference (AIV-P1-418, AIV-P1-464).

## What must be on

| Setting                                       | Check                                                                                           |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Secret scanning                               | `gh api repos/MINDSMITH-AI/credalent --jq .security_and_analysis`: `secret_scanning`            |
| Push protection                               | same output: `secret_scanning_push_protection`                                                  |
| Validity checks                               | same output: `secret_scanning_validity_checks`                                                  |
| Non-provider patterns                         | same output: `secret_scanning_non_provider_patterns`                                            |
| Dependabot alerts and security updates        | same output: `dependabot_security_updates`                                                      |
| CodeQL default setup                          | `gh api repos/MINDSMITH-AI/credalent/code-scanning/default-setup --jq .state`: `configured`     |
| Ruleset "Code scanning gates main"            | `gh api repos/MINDSMITH-AI/credalent/rulesets --jq '.[] \| "\(.name) \(.enforcement)"'`: active |
| Ruleset "Required CI on main" (strict checks) | same output: active                                                                             |

Every `security_and_analysis` entry must read `enabled`. If one reads `disabled`, tell the owner the same day: a public repository with secret scanning off has no check on a pushed credential except the `gitleaks` step below.

## Known gap: Actions logs are not scanned

GitHub secret scanning does not scan GitHub Actions workflow logs. Its documentation lists the Git history on all branches, issues, pull requests, discussions, wikis and secret gists as the scanned locations, and names no setting for workflow logs ([About secret scanning](https://docs.github.com/en/code-security/secret-scanning/introduction/about-secret-scanning), read 25 Dec 2026). The repository's scan history (`gh api repos/MINDSMITH-AI/credalent/secret-scanning/scan-history`) listed `git`, `issues`, `pull-requests` and `discussions` on 11 Dec 2026, with no Actions log entry.

So a secret printed into a workflow log is not caught by GitHub. Three controls cover it:

1. **`gitleaks` on every pull request.** The `secrets` job in [`.github/workflows/pr.yml`](../../.github/workflows/pr.yml) runs `gitleaks git /repo --redact --exit-code 1` over the whole history, and it is a required check on `main`. A secret cannot reach a workflow from the repository unnoticed.
2. **GitHub masks registered secrets in job logs.** Every repository, environment and organisation secret, and any value passed to `::add-mask::`, is replaced with `***` in the log.
3. **Workflows never print secrets or candidate data** (AGENTS.md 1.2 and 1.11). A review rejects an `echo` of a secret, `set -x` around one, or a step that dumps the environment.

If GitHub adds workflow log scanning, switch it on and replace this section with the check for it.

## Proof uses synthetic patterns only

A test of secret scanning or `gitleaks` uses a synthetic pattern in a provider's format on a throwaway branch, never a real credential. Evidence pasted on an issue holds statuses, location types and links only.
