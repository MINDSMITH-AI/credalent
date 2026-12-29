# CI on our own runner

GitHub bills every Actions minute of a private repository beyond the plan's 3,000 a month; December 2026 used about ninety times that (owner, 22 Dec 2026, AIV-P1-721). So the checks, the browser suites and the recorded AI eval run on Linux VMs on the owner's Mac, and only the jobs that sign in to Azure, or hold a recruiter sign-in for a deployed environment, stay on GitHub's runners.

| Runs on our runner (repository variable `CI_RUNNER`)                          | Stays on GitHub's runners                                                                                                   |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `pr`, `e2e`, `e2e-full`, the recorded `ai-eval`, and `release`'s full e2e run | `release` (gate, images, deploys, test stage), `deploy`, `deploy-pilot`, `ai-eval-live`, `nightly-journey`, `dev-journeys`  |
| Free; queues when the Mac is busy or asleep                                   | About 10 minutes a dev release, 35 more a promotion, 30 a night for the journey; no cloud or sign-in secret reaches the Mac |

Each job reads `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}`: with the variable unset, everything runs on GitHub's runners as before.

## Set up a runner

Needs Colima and a `gh` sign-in that administers the repository.

```sh
sh infra/scripts/ci-runner.sh 1   # VM "ci-1" (4 cores, 16 GB and 4 GB of swap, 100 GB), runner "mac-ci-1"
sh infra/scripts/ci-runner.sh 2   # a second one, so two jobs run side by side
```

The script refuses to register a runner while the repository is public: a stranger's pull request could name the runner and run code on the Mac. It still prepares the VM, so the run on switch day is short. The VM mounts no folder of the Mac. The runner runs as root inside it, because the browser jobs run in a container as root and leave files a different user could not clean.

A new VM gets 16 GB: the browser job starts three dev servers, and on 10 GB it was killed for memory (exit 137, 24 Dec 2026, AIV-P1-738). The script never lowers a VM's memory and raises one below 16 GB; two runners are two 16 GB VMs, which a 32 GB Mac cannot spare beside local work, so run one (owner, 23 Dec 2026).

After a restart of the Mac, run the same two commands again: the script starts the VM and the runner, and registers nothing twice. To remove one: `colima delete -p ci-1`, then delete the runner under Settings, Actions, Runners.

## Switch day (the owner, in one sitting)

Done on 22 Dec 2026: the repository is private, `mac-ci-1` and `mac-ci-2` are registered, `CI_RUNNER` is `self-hosted`, and the ruleset "Code scanning gates main" is off. The steps stay here for a rebuild on another machine.

Private without the runner stops CI at 3,000 minutes; the runner without private is the unsafe combination. So:

1. Confirm the Actions budget is $0 with "stop usage" on (Billing, Budgets and alerts). Then nothing can bill.
2. Make the repository private (Settings, General, Danger zone).
3. Turn off the ruleset "Code scanning gates main": CodeQL needs a paid licence on a private repository, and the ruleset would block every merge without its results.
4. `sh infra/scripts/ci-runner.sh 1` and `2`; both print `online`.
5. `gh variable set CI_RUNNER --body self-hosted`.
6. Push an empty commit to a pull request and watch every job land on `mac-ci-*`.

To go back: `gh variable delete CI_RUNNER`. The jobs return to GitHub's runners and spend the plan's minutes.

Not available on a private repository under the Team plan: required reviewers on an environment. `deploy-pilot` still refuses a commit that test has not passed. It reads only release runs named `release: promote`, so a commit released before AIV-P1-721 must be promoted again (`-f promote=true`) before it can go to the pilot.

## Known limits

- The VMs are ARM64. Every image the jobs use has an ARM64 build; the `images` job builds ARM64 images there, as a build check only. `release` builds the deployed images on GitHub's runners.
- Two runners share the Mac with local work. If pull requests queue for long, add a third VM or rent a Linux machine and run the same script's steps there.
- The integration suite's shards (the `integration` job of `pr`) queue here: one runner takes one job at a time, so memory stays that of one shard, and with one runner online no time is saved (each shard adds its own checkout and install). The number of registered runners is the cap on how many run side by side.
- A job waits up to 24 hours for a runner, then fails: the scheduled full e2e (Monday and Thursday, 03:00 UTC) runs when the Mac wakes.
- The VM runs pull request code as root and is not rebuilt between jobs, so it must never hold a secret: that is why the nightly journey and `dev-journeys`, which sign in as the test recruiter, stay on GitHub's runners. Budget for them: the three GitHub-run workflows come to about 2,000 of the 3,000 included minutes a month at 76 releases; at $0 budget the rest of the month's releases stop if that is exceeded, so cut the nightly to weekdays before adding anything there.
- The VM's clock follows the Mac's (Lima's guest agent); the script turns Ubuntu's NTP service off and resets the speed correction it leaves in the kernel, because the two together stepped the clock backward (240 ms every 10 seconds, then 100 ms every 200 seconds from the leftover correction) and failed tests that order rows by time. If time-ordered tests ever fail only on our runner, check `journalctl -u lima-guestagent | grep SyncTime` first.
- No Docker Hub mirror in the VM: images stay cached on the runner, and Testcontainers names the mirror itself.
