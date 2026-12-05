#!/usr/bin/env bash
# Exercise scripts/install.sh against throwaway Claude Code and Codex homes (CLAUDE_CONFIG_DIR,
# CODEX_HOME); the real ~/.claude and ~/.codex are never touched. Needs the claude and codex CLIs;
# a missing one is reported and its cases are skipped. Local sources only, so no network.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
INSTALL=$ROOT/scripts/install.sh
WORK=$(cd "$(mktemp -d "${TMPDIR:-/tmp}/agent-plugins-install-test.XXXXXX")" && pwd -P)
trap 'rm -rf "$WORK"' EXIT
export CLAUDE_CONFIG_DIR=$WORK/claude CODEX_HOME=$WORK/codex
mkdir -p "$CLAUDE_CONFIG_DIR" "$CODEX_HOME"

fails=0
ok() { echo "ok   - $1"; }
bad() { echo "FAIL - $1"; fails=$((fails + 1)); }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

runtimes=()
for rt in claude codex; do
  if command -v "$rt" >/dev/null 2>&1; then runtimes+=("$rt"); else echo "skip - $rt CLI not found"; fi
done
[ ${#runtimes[@]} -gt 0 ] || { echo "no runtime CLI found; nothing tested"; exit 0; }
flags=(); for rt in "${runtimes[@]}"; do flags+=("--$rt"); done

snapshot() { # the user-level files an install writes
  { cat "$CLAUDE_CONFIG_DIR/settings.json" 2>/dev/null; echo '--'; cat "$CODEX_HOME/config.toml" 2>/dev/null; } | shasum
}

# 1. Dry run prints the intended commands and writes nothing. The '+ <command>' lines are the
#    dry run's product (what a real run would execute), so asserting on them runs the artifact.
out=$("$INSTALL" "${flags[@]}" --local "$ROOT" --dry-run)
for rt in "${runtimes[@]}"; do
  check "dry run prints $rt marketplace add" "grep -q '^+ $rt plugin marketplace add $ROOT\$' <<<\"\$out\"" # test-value: ok dry run names the marketplace add a real run executes
done
check "dry run prints claude install" "[[ ! \" ${runtimes[*]} \" =~ ' claude ' ]] || grep -q '^+ claude plugin install backend-architecture@agent-plugins --scope user' <<<\"\$out\""
check "dry run prints codex add" "[[ ! \" ${runtimes[*]} \" =~ ' codex ' ]] || grep -q '^+ codex plugin add backend-architecture@agent-plugins' <<<\"\$out\""
check "dry run writes no config" "[ ! -e \"$CLAUDE_CONFIG_DIR/settings.json\" ] && [ ! -e \"$CODEX_HOME/config.toml\" ]"

# 2. A real run installs and enables the plugin in each runtime.
"$INSTALL" "${flags[@]}" --local "$ROOT" >"$WORK/run1.log" 2>&1 || { cat "$WORK/run1.log"; bad "first install exits 0"; }
for rt in "${runtimes[@]}"; do
  if [ "$rt" = claude ]; then
    check "claude lists the plugin enabled" "claude plugin list 2>/dev/null | grep -A4 'backend-architecture@agent-plugins' | grep -q enabled"
  else
    check "codex lists the plugin enabled" "codex plugin list --json 2>/dev/null | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if any(p[\"pluginId\"]==\"backend-architecture@agent-plugins\" and p[\"enabled\"] for p in d[\"installed\"]) else 1)'"
    check "codex cache carries the whole plugin" "for d in skills shared knowledge scripts agents; do [ -d \"\$(ls -d $CODEX_HOME/plugins/cache/agent-plugins/backend-architecture/*/ | head -1)\$d\" ] || exit 1; done"
  fi
done

# Verify the Figma plugin via a targeted local install and its installed CLI.
(
  export CLAUDE_CONFIG_DIR="$WORK/figma-claude" CODEX_HOME="$WORK/figma-codex"
  mkdir -p "$CLAUDE_CONFIG_DIR" "$CODEX_HOME"
  "$INSTALL" "${flags[@]}" --local "$ROOT" --plugin figma-token-sync >"$WORK/figma-install.log"
  cp -R "$ROOT/plugins/figma-token-sync/tests/fixtures/minimal" "$WORK/consumer"
  for rt in "${runtimes[@]}"; do
    if [ "$rt" = claude ]; then
      plugin_dir=$(claude plugin list --json | python3 -c '
import json,sys
print(next(p["installPath"] for p in json.load(sys.stdin) if p["id"]=="figma-token-sync@agent-plugins" and p["enabled"]))')
    else
      version=$(codex plugin list --json | python3 -c '
import json,sys
print(next(p["version"] for p in json.load(sys.stdin)["installed"] if p["pluginId"]=="figma-token-sync@agent-plugins" and p["enabled"]))')
      plugin_dir="$CODEX_HOME/plugins/cache/agent-plugins/figma-token-sync/$version"
    fi
    test -f "$plugin_dir/skills/sync-tokens/SKILL.md"
    test -f "$plugin_dir/skills/sync-components/SKILL.md"
    test -f "$plugin_dir/profiles/components.schema.json"
    (cd "$WORK" && node "$plugin_dir/scripts/components.mjs" --help &&
      node --input-type=module - "$plugin_dir" <<'JS'
import { pathToFileURL } from 'node:url'
for (const name of ['component-capture', 'component-figma']) {
  await import(pathToFileURL(process.argv[2] + '/lib/' + name + '.mjs'))
}
JS
    )
    (cd "$WORK" && node "$plugin_dir/scripts/cli.mjs" build --project "$WORK/consumer" &&
      node "$plugin_dir/scripts/cli.mjs" check --project "$WORK/consumer")
    echo "ok   - $rt installed Figma plugin builds consumer outside its cache"
  done
)

# 3. A second run changes nothing.
before=$(snapshot)
"$INSTALL" "${flags[@]}" --local "$ROOT" >"$WORK/run2.log" 2>&1 || { cat "$WORK/run2.log"; bad "second install exits 0"; }
check "second run leaves the configs byte-identical" "[ \"$before\" = \"\$(snapshot)\" ]"
check "second run adds no marketplace" "! grep -q '^+ .* plugin marketplace add' \"$WORK/run2.log\"" # test-value: ok the command trace shows a re-run registers nothing twice

# 4. A different checkout is a conflict. Both registrations and backend installs survive.
OTHER=$WORK/other-checkout
mkdir -p "$OTHER"
cp -R "$ROOT/.claude-plugin" "$ROOT/.agents" "$ROOT/plugins" "$OTHER/"
before=$(snapshot)
for rt in "${runtimes[@]}"; do
  if "$INSTALL" "--$rt" --local "$OTHER" --plugin fe-architecture >"$WORK/conflict.log" 2>&1; then
    bad "$rt accepted a source switch"
  else
    check "$rt identifies a source conflict" "grep -q 'different source or ref' '$WORK/conflict.log'"
    check "$rt issued no mutating commands" "! grep -q '^+ ' '$WORK/conflict.log'"
  fi
  "$rt" plugin list --json | python3 -c '
import json, sys
plugins = json.load(sys.stdin)
if isinstance(plugins, dict):
    plugins = plugins["installed"]
assert any(p.get("pluginId", p.get("id")) == "backend-architecture@agent-plugins" and p["enabled"] for p in plugins)'
done
check "source conflict preserves both configs" '[ "$before" = "$(snapshot)" ]'

# Prepare a Git marketplace using only loopback-free local Git transport. The
# native CLIs see a GitHub source and a real pin, including after a restart.
export CLAUDE_CONFIG_DIR=$WORK/pinned-claude CODEX_HOME=$WORK/pinned-codex
mkdir -p "$CLAUDE_CONFIG_DIR" "$CODEX_HOME"
git -C "$OTHER" init -q -b main
git -C "$OTHER" add -- .claude-plugin .agents plugins
git -C "$OTHER" -c user.name=Fixture -c user.email=fixture@example.invalid \
  -c commit.gpgsign=false commit -qm "Install fixture"
revision=$(git -C "$OTHER" rev-parse HEAD)
export GIT_CONFIG_COUNT=2
export GIT_CONFIG_KEY_0="url.file://$OTHER.insteadOf" GIT_CONFIG_VALUE_0='https://github.com/tohachan/agent-plugins.git'
export GIT_CONFIG_KEY_1="url.file://$OTHER.insteadOf" GIT_CONFIG_VALUE_1='git@github.com:tohachan/agent-plugins.git'
export GIT_ALLOW_PROTOCOL=file GIT_TERMINAL_PROMPT=0
out=$("$INSTALL" "${flags[@]}" --ref main --plugin backend-architecture --dry-run)
for rt in "${runtimes[@]}"; do
  if [ "$rt" = claude ]; then want='^+ claude plugin marketplace add tohachan/agent-plugins#main$'
  else want='^+ codex plugin marketplace add tohachan/agent-plugins --ref main$'; fi
  check "$rt receives the requested ref" "grep -q '$want' <<<\"\$out\""
done

# Codex is the second runtime. A conflicting Codex pin must be detected before
# even a missing Claude registration can be created.
if command -v codex >/dev/null; then
  "$INSTALL" --codex --ref main --plugin backend-architecture >"$WORK/git-first.log" 2>&1
  if "$INSTALL" "${flags[@]}" --ref "$revision" --plugin fe-architecture >"$WORK/git-conflict.log" 2>&1; then
    bad "existing main registration accepted a different requested revision"
  else
    check "cross-runtime preflight writes nothing on ref conflict" "! grep -q '^+ ' '$WORK/git-conflict.log'"
    check "second-runtime failure preserves empty Claude registration" '[ ! -e "$CLAUDE_CONFIG_DIR/settings.json" ]'
  fi
fi
"$INSTALL" "${flags[@]}" --ref main --plugin backend-architecture >"$WORK/git-retry.log" 2>&1
"$INSTALL" "${flags[@]}" --ref main --plugin backend-architecture >"$WORK/git-repeat.log" 2>&1
for rt in "${runtimes[@]}"; do
  if "$INSTALL" "--$rt" --ref "$revision" --plugin fe-architecture >"$WORK/ref-conflict.log" 2>&1; then
    bad "$rt accepted a different pin at the same Git HEAD"
  else
    check "$rt rejected the pin before updating the marketplace" "grep -q 'different source or ref' '$WORK/ref-conflict.log' && ! grep -q '^+ ' '$WORK/ref-conflict.log'"
  fi
done

# 5. A runtime named explicitly whose CLI is missing fails; an implicit one is skipped.
NOBIN=$WORK/nobin; mkdir -p "$NOBIN"; ln -s "$(command -v python3)" "$NOBIN/python3"
for t in bash dirname sed tr cat pwd; do ln -s "$(command -v $t)" "$NOBIN/$t"; done
check "explicit --codex without the CLI fails" "! PATH=$NOBIN \"$NOBIN/bash\" \"$INSTALL\" --codex --local \"$ROOT\" --dry-run >/dev/null 2>&1"
check "implicit runtimes without CLIs are skipped, exit 0, nothing run" "out=\$(PATH=$NOBIN \"$NOBIN/bash\" \"$INSTALL\" --local \"$ROOT\" --dry-run 2>&1) && ! grep -q '^+ ' <<<\"\$out\""

# 6. Bad arguments are refused.
check "unknown flag exits 2" "\"$INSTALL\" --bogus >/dev/null 2>&1; [ \$? -eq 2 ]"
check "--ref with --local exits 2" "\"$INSTALL\" --local \"$ROOT\" --ref main >/dev/null 2>&1; [ \$? -eq 2 ]"

[ "$fails" -eq 0 ] && echo "install tests passed" || { echo "$fails install test(s) failed"; exit 1; }
