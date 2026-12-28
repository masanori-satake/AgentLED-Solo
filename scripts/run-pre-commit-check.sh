#!/usr/bin/env bash
if command -v node >/dev/null 2>&1; then
  node scripts/check-version.js --check-bump || exit 1
  # README アンカー検査は check-readme-anchors hook 側で実行する
  # （pre-commit.ci で check-version を skip しても失われないよう分離）。
else
  echo "Warning: node executable not found in PATH. Skipping local version check."
fi
