#!/bin/bash
# Refuses a commit if staged changes contain anything that looks like a key,
# secret or token, or if a private file (.env, config.json, data/) is staged.
# Installed as .git/hooks/pre-commit by scripts/install-hooks.sh.
set -euo pipefail
bad=0
if git diff --cached --name-only | grep -qE '(^|/)\.env$|(^|/)config\.json$|^data/'; then
  echo "✋ Refusing to commit a private file (.env, config.json or data/)."; bad=1
fi
patterns='oc_sk_[A-Za-z0-9_]{10,}|GOCSPX-[A-Za-z0-9_-]{10,}|sk-ant-[A-Za-z0-9_-]{10,}|ya29\.[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{30,}|[0-9]{6,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com|"refresh_token"\s*:\s*"[^"]{8,}"'
if git diff --cached -U0 | grep -E '^\+' | grep -qE "$patterns"; then
  echo "✋ Refusing to commit: the staged changes contain what looks like an API key or token."
  git diff --cached -U0 | grep -E '^\+' | grep -nE "$patterns" | sed -E 's/(.{12}).*/\1…/' ; bad=1
fi
exit $bad
