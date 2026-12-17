#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 || ! "$1" =~ ^[a-zA-Z0-9_-]+$ ]]; then
  echo "Usage: $0 <backend-function-name>" >&2
  exit 2
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FUNCTION_DIR="$ROOT_DIR/backend/$1"
OUTPUT_DIR="$ROOT_DIR/dist"
OUTPUT_FILE="$OUTPUT_DIR/$1.zip"

if [[ ! -d "$FUNCTION_DIR" ]]; then
  echo "Backend function folder not found: $FUNCTION_DIR" >&2
  exit 1
fi

if ! command -v zip >/dev/null 2>&1; then
  echo "The zip command is required to package Lambda functions." >&2
  exit 1
fi

mkdir -p "$OUTPUT_DIR"
rm -f "$OUTPUT_FILE"
(
  cd "$FUNCTION_DIR"
  zip -r "$OUTPUT_FILE" . -x "node_modules/*" "node_modules/**"
)

echo "Created $OUTPUT_FILE"
