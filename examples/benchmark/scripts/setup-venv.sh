#!/usr/bin/env bash
# Create/refresh the Python venv for notebooks.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ ! -d .venv ]]; then
  python3 -m venv .venv
  echo "Created .venv"
fi

# shellcheck disable=SC1091
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m ipykernel install --user --name=toolweave-benchmark --display-name="Python (toolweave benchmark)"

echo ""
echo "Done. In Cursor: Select Kernel → Python (toolweave benchmark)"
echo "  or:  ${ROOT}/.venv/bin/python"
echo ""
echo "Run agents first, then open notebooks/compare.ipynb:"
echo "  pnpm bench -- --k 1"
