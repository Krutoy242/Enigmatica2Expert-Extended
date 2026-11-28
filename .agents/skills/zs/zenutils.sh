#!/usr/bin/env sh
# Usage: bash .agents/skills/zs/zenutils.sh <folder/page>
# Example: bash .agents/skills/zs/zenutils.sh ZenExpansion/NullishOperators
# A leading "/" and a trailing ".md" are accepted, so a wiki path can be pasted as-is.
set -eu

if [ $# -ne 1 ] || [ -z "$1" ]; then
    echo "Usage: bash .agents/skills/zs/zenutils.sh <folder/page>" >&2
    echo "Example: bash .agents/skills/zs/zenutils.sh ZenExpansion/NullishOperators" >&2
    exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
    echo "Error: curl not found" >&2
    echo "List locally available pages in ~docs/ZenUtils.wiki/." >&2
    exit 1
fi

page=${1#/}
page=${page%.md}
url="https://raw.githubusercontent.com/wiki/friendlyhj/ZenUtils/$page.md"

body_file=$(mktemp)
trap 'rm -f -- "$body_file" 2>/dev/null' EXIT INT TERM

# --fail would fold a proxy/VPN reset or a 5xx into "not found"; ask curl for the status
# separately so the message says which of the two happened.
if ! status=$(curl -sS -L --connect-timeout 10 --max-time 30 -o "$body_file" -w '%{http_code}' "$url"); then
    echo "Error: failed to fetch $url (network error)" >&2
    echo "List locally available pages in ~docs/ZenUtils.wiki/." >&2
    exit 1
fi

if [ "$status" != "200" ]; then
    echo "Error: failed to fetch $url (HTTP $status)" >&2
    echo "List locally available pages in ~docs/ZenUtils.wiki/." >&2
    exit 1
fi

cat -- "$body_file"
