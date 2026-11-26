#!/bin/bash
# One-time: make git run scripts/check-secrets.sh before every commit.
cd "$(dirname "$0")/.." && ln -sf ../../scripts/check-secrets.sh .git/hooks/pre-commit && echo "Secret check installed."
