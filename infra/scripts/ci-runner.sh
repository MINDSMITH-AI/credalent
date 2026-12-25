#!/bin/sh
# AIV-P1-721: one self-hosted GitHub Actions runner in its own Linux VM on this Mac (docs/runbooks/self-hosted-runner.md).
# One runner per VM: jobs bind host ports (web-vitals' PostgreSQL on 5432) and build into one Docker daemon, so two runners
# in one VM would collide. Run it again for the same number to finish a half-made runner, and after every restart of the
# Mac: it starts the VM and the runner (the runner's disk is mounted too late for its service to start alone).
# Usage: sh infra/scripts/ci-runner.sh <n>      n = 1, 2, ...  the VM is the Colima profile ci-<n>, the runner mac-ci-<n>
set -eu

n=${1:?usage: ci-runner.sh <n>}
repo=MINDSMITH-AI/credalent
# Pinned with GitHub's published checksum; a runner updates itself afterwards.
version=2.339.0
sha256=e129f0ffb318df105d5bfe077981e1e064fda500be5e9f115574f490d0e21429
profile="ci-$n"

# --mount none: no folder of this Mac is visible in the VM, so a job cannot read or change the owner's files.
# --activate=false: this Mac's Docker context stays on the owner's own Colima, which local tests use.
# The browser job (three dev servers) needs 16 GB: at 10 it was killed for memory (AIV-P1-738). A new VM gets that size.
# One that exists keeps its own, raised to 16 GB if it is smaller: the size flags used to go on every start, which put a
# VM the owner had raised back to 10. --mount none goes on every start, so a saved mount never reaches a runner.
config="$HOME/.colima/$profile/colima.yaml"
size='--cpus 4 --memory 16 --disk 100'
[ -e "$config" ] && size=$(awk '/^memory:/ && $2 < 16 { print "--memory 16" }' "$config")
# shellcheck disable=SC2086 # $size is a list of flags, or empty
colima status -p "$profile" > /dev/null 2>&1 || colima start -p "$profile" $size --mount none --activate=false

vm() { colima ssh -p "$profile" -- sudo "$@"; }

# What the jobs expect of ubuntu-latest and the VM image lacks: jq, gh (notify-failure.mjs) and the Azure CLI (pr.yml
# "infra" builds the Bicep). A weekly prune keeps images and build cache from filling the disk.
# shortcut: no Docker Hub mirror in the VM (Colima rewrites the daemon settings on every start); the images stay cached on
# this runner and Testcontainers names the mirror itself. Set it in the profile's colima.yaml if pulls are ever refused.
vm sh -s << 'EOF'
set -eu
export DEBIAN_FRONTEND=noninteractive
command -v jq > /dev/null && command -v gh > /dev/null && command -v az > /dev/null && command -v cron > /dev/null || {
  apt-get update -qq
  apt-get install -y -qq jq gh curl ca-certificates cron > /dev/null
  command -v az > /dev/null || curl -fsSL https://aka.ms/InstallAzureCLIDeb | bash > /dev/null
}
echo '0 3 * * 0 root docker system prune -af --filter until=168h' > /etc/cron.d/ci-prune
# The e2e job (three dev servers and Chromium) peaked at 7 GB and was killed in an 8 GB VM with no swap (22 Dec 2026).
if ! grep -q '^/swapfile ' /etc/fstab; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile > /dev/null
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
swapon -a
# One clock source only. Lima's guest agent already sets the VM's clock from the Mac; with Ubuntu's NTP service also on,
# the two pulled against each other and the clock stepped back about 240 ms every 10 seconds, which failed integration
# tests that order rows by time (measured 22 Dec 2026). The service leaves its speed correction in the kernel (500 ppm
# fast: a 100 ms step back every 200 seconds), so that is reset to zero too (adjtimex, ADJ_FREQUENCY).
systemctl disable --now systemd-timesyncd 2> /dev/null || true
python3 -c 'import ctypes; t = (ctypes.c_long * 40)(); t[0] = 2; ctypes.CDLL(None).adjtimex(t)'
EOF

# A stranger's pull request to a public repository can name this runner and run its code here.
if [ "$(gh repo view "$repo" --json isPrivate --jq .isPrivate)" != true ]; then
  echo "$repo is public: runner not registered. The VM $profile is ready; run this again once the repository is private." >&2
  exit 1
fi

# On the VM's data disk (its root disk is 20 GB). Each step runs only if it has not: a rerun finishes a half-made runner.
dir="/mnt/lima-colima-$profile/actions-runner"
# The token only when there is something to register, and through a pipe: a sudo argument is written to the VM's auth log,
# which a later job could read.
if ! vm test -f "$dir/.runner"; then
  gh api -X POST "repos/$repo/actions/runners/registration-token" --jq .token | vm sh -c 'umask 077; cat > /run/ci-runner-token'
fi
# As root: the e2e jobs run in a container as root and leave root-owned files in the workspace, which a runner under
# another user cannot clean before its next job. The VM holds nothing but the runner.
vm env VERSION="$version" SHA256="$sha256" URL="https://github.com/$repo" NAME="mac-ci-$n" DIR="$dir" sh -s << 'EOF'
set -eu
mkdir -p "$DIR" && cd "$DIR"
if ! test -f .runner; then
  file="actions-runner-linux-arm64-$VERSION.tar.gz"
  curl -fsSLO "https://github.com/actions/runner/releases/download/v$VERSION/$file"
  echo "$SHA256  $file" | sha256sum -c -
  tar xzf "$file" && rm "$file"
  ./bin/installdependencies.sh > /dev/null
  RUNNER_ALLOW_RUNASROOT=1 ./config.sh --unattended --url "$URL" --token "$(cat /run/ci-runner-token)" --name "$NAME" --replace
  rm -f /run/ci-runner-token
fi
test -f .service || ./svc.sh install root
# One killed job process must not stop the runner for good: by default systemd stops the whole service on an OOM kill.
unit="/etc/systemd/system/$(cat .service).d"
mkdir -p "$unit" && printf '[Service]\nOOMPolicy=continue\nRestart=always\nRestartSec=5\n' > "$unit/keep-running.conf"
systemctl daemon-reload
./svc.sh start > /dev/null
EOF
# Fails when GitHub does not list the runner (deleted there: remove the VM and run this again).
gh api "repos/$repo/actions/runners" --jq ".runners[] | select(.name == \"mac-ci-$n\") | \"\(.name): \(.status)\"" | grep .
