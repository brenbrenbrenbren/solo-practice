#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! /usr/bin/xcode-select -p >/dev/null 2>&1 && ! command -v python3 | grep -vq '^/usr/bin/'; then
  echo "macOS needs its free command line tools first. Accept the prompt, then open this again."
  /usr/bin/xcode-select --install
  exit 1
fi
exec python3 install.py
