#!/usr/bin/env bash
# Install the plugins of this marketplace globally (user scope) for Claude Code and Codex.
#
#   scripts/install.sh [--claude] [--codex] [--local [PATH]] [--ref REF] [--plugin NAME]... [--dry-run]
#
# With neither --claude nor --codex both runtimes are installed, and a runtime whose CLI is
# missing is skipped with a warning; a runtime named explicitly is required. The source is the
# GitHub repository by default; --local installs from a checkout (this one when PATH is omitted).
# Existing registrations must match the requested source and any explicit ref. To try another
# revision alongside an existing registration, use a separate CODEX_HOME or CLAUDE_CONFIG_DIR.
set -euo pipefail

MARKETPLACE=agent-plugins
GITHUB_REPO=tohachan/agent-plugins
REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

want_claude=0 want_codex=0 local_path='' ref='' dry_run=0 plugins=()
usage() { sed -n '2,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }
while [ $# -gt 0 ]; do
  case "$1" in
    --claude) want_claude=1 ;;
    --codex) want_codex=1 ;;
    --local)
      if [ $# -gt 1 ] && [ "${2#--}" = "$2" ]; then local_path=$2; shift; else local_path=$REPO_ROOT; fi ;;
    --ref) ref=${2:?--ref needs a value}; shift ;;
    --plugin) plugins+=("${2:?--plugin needs a value}"); shift ;;
    --dry-run) dry_run=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "install.sh: unknown argument $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done
explicit=$((want_claude + want_codex))
[ "$explicit" -eq 0 ] && want_claude=1 want_codex=1

if [ -n "$local_path" ]; then
  [ -d "$local_path" ] || { echo "install.sh: $local_path is not a directory" >&2; exit 2; }
  local_path=$(cd "$local_path" && pwd -P)
  [ -z "$ref" ] || { echo "install.sh: --ref applies to the GitHub source, not --local" >&2; exit 2; }
fi
manifest_root=${local_path:-$REPO_ROOT}
if [ ${#plugins[@]} -eq 0 ]; then
  # Every plugin both marketplaces list; read from the checkout the script runs from or installs.
  while IFS= read -r p; do plugins+=("$p"); done < <(python3 - "$manifest_root" <<'PY'
import json, sys, pathlib
root = pathlib.Path(sys.argv[1])
names = [[p['name'] for p in json.loads((root / f).read_text())['plugins']]
         for f in ('.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json')]
print('\n'.join(n for n in names[0] if n in names[1]))
PY
)
fi
[ ${#plugins[@]} -gt 0 ] || { echo "install.sh: no plugins found in $manifest_root" >&2; exit 1; }

run() {
  printf '+'; printf ' %q' "$@"; printf '\n'
  [ "$dry_run" -eq 1 ] || "$@"
}

source_arg=${local_path:-$GITHUB_REPO}
runtimes=()
actions=()
claude_installed=''
# Inspect every selected runtime before changing any of them.
for rt in claude codex; do
  if [[ $rt = claude && $want_claude = 0 || $rt = codex && $want_codex = 0 ]]; then continue; fi
  if ! command -v "$rt" >/dev/null 2>&1; then
    if [ "$explicit" -gt 0 ]; then echo "install.sh: $rt CLI not found" >&2; exit 1; fi
    echo "== $rt: CLI not found, skipped"
    continue
  fi
  action=$("$rt" plugin marketplace list --json |
    python3 "$REPO_ROOT/scripts/marketplace-state.py" "$rt" "$MARKETPLACE" "$GITHUB_REPO" "$local_path" "$ref")
  if [ "$rt" = claude ]; then
    claude_installed=$(claude plugin list --json | python3 -c '
import json, sys
for plugin in json.load(sys.stdin):
    if plugin["scope"] == "user":
        print(plugin["id"])')
  fi
  runtimes+=("$rt")
  actions+=("$action")
done

for i in "${!runtimes[@]}"; do
  rt=${runtimes[i]}
  echo "== $rt"
  case ${actions[i]} in
    add)
      if [ -z "$ref" ]; then run "$rt" plugin marketplace add "$source_arg"
      elif [ "$rt" = claude ]; then run claude plugin marketplace add "$source_arg#$ref"
      else run codex plugin marketplace add "$source_arg" --ref "$ref"; fi
      ;;
    refresh)
      if [ "$rt" = claude ]; then run claude plugin marketplace update "$MARKETPLACE"
      else run codex plugin marketplace upgrade "$MARKETPLACE"; fi
      ;;
    reuse) echo "marketplace $MARKETPLACE already registered from $local_path" ;;
  esac
  for p in "${plugins[@]}"; do
    id="$p@$MARKETPLACE"
    if [ "$rt" = codex ]; then run codex plugin add "$id"
    elif grep -Fxq -- "$id" <<< "$claude_installed"; then run claude plugin update "$id" --scope user
    else run claude plugin install "$id" --scope user; fi
  done
done
if [ "$dry_run" -eq 0 ]; then
  echo "Done. Start a new Claude Code or Codex session (or /reload-plugins in Claude Code) to load the skills."
fi
