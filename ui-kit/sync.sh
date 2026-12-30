#!/usr/bin/env bash
# Copia il kit UI canonico in tutti i plugin della suite.
set -euo pipefail
cd "$(dirname "$0")/.."
for p in cockpit blackbox recon arsenal scope ambra-studio; do
  cp ui-kit/hacker-ui.tsx "$p/shared/ui.tsx"
done
echo "UI kit sincronizzato: cockpit blackbox recon arsenal scope ambra-studio"
