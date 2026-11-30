#!/usr/bin/env bash
# Commits only if no API key or token is found. Prints file names and commit IDs, never keys.
# Usage: bash scripts/safe_commit.sh "commit message"
set -u
msg=${1:?Usage: bash scripts/safe_commit.sh "commit message"}
cd "$(git rev-parse --show-toplevel)" || exit 1
pattern='gsk_[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{30,}|AQ\.[A-Za-z0-9_-]{30,}|hf_[A-Za-z0-9]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|BEGIN [A-Z ]*PRIVATE KEY'

# keep the Python environment, archives and downloads out of git
touch .gitignore
for line in 'kalam/' '*.tar.gz' '*.zip' 'file-list.txt' 'web/vendor/' 'node_modules/' 'models/*.bin' '.env' '.env.*'; do
  grep -qxF -- "$line" .gitignore || { [ -z "$(tail -c1 .gitignore)" ] || echo >> .gitignore; echo "$line" >> .gitignore; }
done

git add -A || exit 1
bad=0

echo "== Checking files to be committed"
if git grep --cached -I -l -E -e "$pattern"; then echo "Possible key in the files listed above."; bad=1; fi

echo "== Checking earlier commits"
old=$(git log --all --extended-regexp -G"$pattern" --format='%h %ad %s' --date=short)
if [ -n "$old" ]; then echo "$old"; echo "Possible key in the commits listed above."; bad=1; fi

echo "== Checking for things that should not be in git"
junk=$(git ls-files | grep -E '^kalam/|(^|/)node_modules/|\.(tar\.gz|zip|bin|safetensors|pem|key)$|(^|/)\.env(\..*)?$')
if [ -n "$junk" ]; then echo "$junk" | head -10; echo "($(echo "$junk" | wc -l) such files)"; bad=1; fi

if [ "$bad" -ne 0 ]; then
  echo "NOT committed. Do not push. Send the output above (it contains no keys)."
  exit 1
fi
echo "No known key patterns found."
if git diff --cached --quiet; then echo "Nothing new to commit."; else git commit -q -m "$msg" && git log -1 --stat | tail -25; fi
