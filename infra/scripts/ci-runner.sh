#!/bin/sh
# AIV-P1-721: one self-hosted GitHub Actions runner in its own Linux VM on this Mac (docs/runbooks/self-hosted-runner.md).
# One runner per VM: jobs bind host ports (web-vitals' PostgreSQL on 5432) and build into one Docker daemon, so two runners
# in one VM would collide. Run it again for the same number to finish or repair a runner; nothing is registered twice.
# Usage: sh infra/scripts/ci-runner.sh <n>      n = 1, 2, ...  the VM is the Colima profile ci-<n>, the runner mac-ci-<n>
set -eu

n=${1:?usage: ci-runner.sh <n>}
repo=MINDSMITH-AI/credalent
# Pinned with GitHub's published checksum; a runner updates itself afterwards.
version=2.339.0
sha256=e129f0ffb318df105d5bfe077981e1e064fda500be5e9f115574f490d0e21429
profile="ci-$n"

# --mount none: no folder of this Mac is visible in the VM, so a job cannot read or change the owner's files.
colima status -p "$profile" > /dev/null 2>&1 || colima start -p "$profile" --cpus 4 --memory 8 --disk 60 --mount none

vm() { colima ssh -p "$profile" -- sudo "$@"; }

# What the jobs expect of ubuntu-latest and the VM image lacks: jq and the Azure CLI (pr.yml "infra" builds the Bicep).
# A weekly prune keeps images and build cache from filling the disk.
vm sh -s << 'EOF'
set -eu
export DEBIAN_FRONTEND=noninteractive
command -v jq > /dev/null && command -v az > /dev/null && command -v cron > /dev/null || {
  apt-get update -qq
  apt-get install -y -qq jq curl ca-certificates cron > /dev/null
  command -v az > /dev/null || curl -fsSL https://aka.ms/InstallAzureCLIDeb | bash > /dev/null
}
echo '0 3 * * 0 root docker system prune -af --filter until=168h' > /etc/cron.d/ci-prune
EOF

# A stranger's pull request to a public repository can name this runner and run its code here.
if [ "$(gh repo view "$repo" --json isPrivate --jq .isPrivate)" != true ]; then
  echo "$repo is public: runner not registered. The VM $profile is ready; run this again once the repository is private." >&2
  exit 1
fi

if vm test -f /opt/actions-runner/.runner; then
  echo "mac-ci-$n is already registered"
else
  token=$(gh api -X POST "repos/$repo/actions/runners/registration-token" --jq .token)
  # As root: the e2e jobs run in a container as root and leave root-owned files in the workspace, which a runner under
  # another user cannot clean before its next job. The VM holds nothing but the runner.
  vm env VERSION="$version" SHA256="$sha256" URL="https://github.com/$repo" TOKEN="$token" NAME="mac-ci-$n" sh -s << 'EOF'
set -eu
mkdir -p /opt/actions-runner && cd /opt/actions-runner
file="actions-runner-linux-arm64-$VERSION.tar.gz"
curl -fsSLO "https://github.com/actions/runner/releases/download/v$VERSION/$file"
echo "$SHA256  $file" | sha256sum -c -
tar xzf "$file" && rm "$file"
./bin/installdependencies.sh > /dev/null
RUNNER_ALLOW_RUNASROOT=1 ./config.sh --unattended --url "$URL" --token "$TOKEN" --name "$NAME" --replace
./svc.sh install root
EOF
fi
vm sh -c 'cd /opt/actions-runner && ./svc.sh start' > /dev/null
gh api "repos/$repo/actions/runners" --jq ".runners[] | select(.name == \"mac-ci-$n\") | \"\(.name): \(.status)\""
