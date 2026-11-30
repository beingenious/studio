#!/bin/bash
# Fails unless each file named in latest-mac.yml was built under that exact name, with its
# blockmap: a name with a space is uploaded under another name and breaks draft rebuilds.
set -euo pipefail

dist="${1:-dist}"
urls="$(awk '/url: / {print $NF}' "$dist/latest-mac.yml")"
[ -n "$urls" ] || { echo "No file in $dist/latest-mac.yml"; exit 1; }

for url in $urls; do
  for file in "$url" "$url.blockmap"; do
    [ -f "$dist/$file" ] || { echo "Not built under its published name: $file"; exit 1; }
  done
done
echo "macOS update files match their published names"
