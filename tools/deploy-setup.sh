#!/bin/bash
# One-time GitHub Pages setup: create the public repo, enable Pages (GitHub Actions), push, wait for deploy.
# Requires: gh auth login (once). Usage: bash tools/deploy-setup.sh [repo-name]
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=${1:-pauza-english}

gh auth status >/dev/null 2>&1 || { echo "Not logged in. Run: gh auth login"; exit 1; }
OWNER=$(gh api user -q .login)
UID_=$(gh api user -q .id)

# Use the GitHub no-reply address for this public repo (keeps personal/work e-mails out of public history).
NOREPLY="${UID_}+${OWNER}@users.noreply.github.com"
if [ "$(git config user.email || true)" != "$NOREPLY" ]; then
  git config user.email "$NOREPLY"
  git config user.name "$OWNER"
  if ! git ls-remote --exit-code origin >/dev/null 2>&1; then
    # nothing published yet: re-author local commits with the no-reply identity
    git -c rebase.autoStash=true rebase -q -r --root --exec 'git commit -q --amend --no-edit --reset-author'
  fi
fi

if ! gh repo view "$OWNER/$REPO" >/dev/null 2>&1; then
  gh repo create "$OWNER/$REPO" --public --description "Pauza — English for IT and interviews in short breaks (personal PWA)" >/dev/null
  echo "created github.com/$OWNER/$REPO"
fi
git remote get-url origin >/dev/null 2>&1 || git remote add origin "https://github.com/$OWNER/$REPO.git"

# Pages with GitHub Actions as the build source (idempotent)
gh api -X POST "repos/$OWNER/$REPO/pages" -f build_type=workflow >/dev/null 2>&1 \
  || gh api -X PUT "repos/$OWNER/$REPO/pages" -f build_type=workflow >/dev/null 2>&1 || true

# authenticate this push through gh without touching the global git config
git -c credential.helper= -c "credential.helper=!gh auth git-credential" push -u origin main
sleep 8
RUN=$(gh run list --repo "$OWNER/$REPO" --workflow deploy.yml --limit 1 --json databaseId -q '.[0].databaseId')
gh run watch "$RUN" --repo "$OWNER/$REPO" --exit-status

URL="https://$(echo "$OWNER" | tr '[:upper:]' '[:lower:]').github.io/$REPO/"
node -e "const fs=require('fs');const f='tools/config.json';const c=JSON.parse(fs.readFileSync(f));c.appUrl=process.argv[1];fs.writeFileSync(f, JSON.stringify(c,null,2)+'\n')" "$URL"
echo "Deployed: $URL"
