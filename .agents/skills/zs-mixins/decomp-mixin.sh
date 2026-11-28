#!/bin/bash
# Decompile one .class file (usually from .mixin.out/class/ after mixins applied) with CFR
# and print the Java source to stdout. Result is cached next to the class as <Class>.java.
set -euo pipefail

usage() {
    echo "Usage: bash .agents/skills/zs-mixins/decomp-mixin.sh [-f|--force] <class-file>" >&2
    echo "Example: bash .agents/skills/zs-mixins/decomp-mixin.sh .mixin.out/class/com/example/Target.class" >&2
    echo "  -f, --force  ignore a cached <Class>.java and decompile again" >&2
    exit 1
}

force=0
while [[ $# -gt 0 ]]; do
    case "$1" in
        -f|--force) force=1; shift ;;
        -h|--help) usage ;;
        --) shift; break ;;
        -*) echo "Error: unknown option: $1" >&2; usage ;;
        *) break ;;
    esac
done
[[ $# -eq 1 ]] || usage

if ! command -v java &>/dev/null; then
    echo "Error: java command not found" >&2
    exit 1
fi

# CFR lives in the instance root (same place `pnpm mod-source` looks for it).
# Script is at <instance>/.agents/skills/zs-mixins/decomp-mixin.sh.
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
instance_dir=$(cd -- "$script_dir/../../.." && pwd -P)

cfr_jar=""
if [[ -n ${CFR_JAR+x} ]]; then
    # An explicit override that does not resolve is a mistake, not a hint to fall back.
    if [[ -z $CFR_JAR ]]; then
        echo "Error: CFR_JAR is set but empty" >&2
        exit 1
    fi
    if [[ ! -f $CFR_JAR ]]; then
        echo "Error: CFR_JAR not found: $CFR_JAR" >&2
        exit 1
    fi
    cfr_jar=$CFR_JAR
else
    for candidate in "$instance_dir"/cfr*.jar "$PWD"/cfr*.jar; do
        if [[ -f $candidate ]]; then
            cfr_jar=$candidate
            break
        fi
    done
fi

if [[ -z $cfr_jar ]]; then
    echo "Error: cfr*.jar not found (looked in \$CFR_JAR, $instance_dir, $PWD)" >&2
    echo "Download it from https://github.com/leibnitz27/cfr/releases into the instance root." >&2
    exit 1
fi

f=$1

if [[ ! -f "$f" ]]; then
    echo "Error: file not found: $f" >&2
    exit 1
fi

if [[ ! -r "$f" ]]; then
    echo "Error: cannot read file: $f" >&2
    exit 1
fi

case "$f" in
    *.class) ;;
    *)
        echo "Error: not a .class file: $f" >&2
        exit 1
        ;;
esac

# Absolute path, so a bare file name works from the class's own directory.
# A `class_dir` of "/" would make "//name.class" (a UNC share on MSYS), hence the empty form.
class_dir=$(cd -- "$(dirname -- "$f")" && pwd -P)
if [[ $class_dir == / ]]; then
    class_dir=""
fi
class_file="$class_dir/$(basename -- "$f")"
class_name=$(basename -- "${class_file%.class}")

# A Windows JVM reads an MSYS symlink as a cookie instead of the class ("Magic != Cafebabe").
jvm_class_file=$class_file
if command -v readlink &>/dev/null; then
    resolved=$(readlink -f -- "$class_file" 2>/dev/null || true)
    if [[ -n $resolved ]]; then
        jvm_class_file=$resolved
    fi
fi

# Cache: only this class's own .java counts (a same-directory sibling decompile must not match).
java_file="${class_file%.class}.java"

# CFR is a JVM app: an MSYS-style /d/... path makes it emit nothing and exit 0.
win_path() {
    if command -v cygpath &>/dev/null; then
        cygpath -w -- "$1"
    else
        printf '%s' "$1"
    fi
}

# A 0-byte <Class>.java is a leftover of an interrupted run, not a cache hit.
if (( force )) || [[ ! -s "$java_file" || "$class_file" -nt "$java_file" ]]; then
    echo "Decompiling: $f" >&2

    # Resolve the JVM paths before the `if`, so a cygpath failure still aborts under `set -e`.
    cfr_jar_win=$(win_path "$cfr_jar")
    class_file_win=$(win_path "$jvm_class_file")

    tmp_file=""
    cache_ok=0
    if [[ -w ${class_dir:-/} ]]; then
        # mktemp prints nothing on failure; the assignment must not end the script.
        tmp_file=$(mktemp -- "${class_dir}/.${class_name}.XXXXXX.java.tmp" 2>/dev/null) || tmp_file=""
        if [[ -n $tmp_file ]]; then
            cache_ok=1
        fi
    fi
    if [[ -z $tmp_file ]]; then
        tmp_file=$(mktemp -- "${TMPDIR:-/tmp}/${class_name}.XXXXXX.java.tmp")
    fi
    err_file=$(mktemp -- "${TMPDIR:-/tmp}/${class_name}.XXXXXX.err")
    # plain EXIT: the original INT/TERM dispositions are restored after it finishes.
    trap 'rm -f -- "$tmp_file" "$err_file"' EXIT

    # The redirections belong to the command, so they are not part of anything `!` negates.
    if ! java -jar "$cfr_jar_win" "$class_file_win" >"$tmp_file" 2>"$err_file"; then
        echo "Error: decompilation failed" >&2
        cat -- "$err_file" >&2
        exit 1
    fi

    if [[ ! -s "$tmp_file" ]]; then
        echo "Error: CFR produced no source for $class_name" >&2
        cat -- "$err_file" >&2
        exit 1
    fi

    if (( cache_ok )); then
        mv -f -- "$tmp_file" "$java_file"
        trap - EXIT
    else
        echo "Note: $class_dir is not writable, not caching the source." >&2
        cat -- "$tmp_file"
        exit 0
    fi
fi

cat -- "$java_file"
