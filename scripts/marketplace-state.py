"""Compare a requested marketplace to an effective CLI registration without changing it."""
import json
import os
import re
import signal
import subprocess
import sys


def codex_git_source(name):
    # Codex marketplace list may omit the ref. Read the effective configuration
    # through the CLI, which handles profiles, project settings and TOML versions.
    with subprocess.Popen(
        ["codex", "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        text=True,
    ) as server:
        def request(message):
            server.stdin.write(json.dumps(message) + "\n")
            server.stdin.flush()
            if "id" in message:
                for line in server.stdout:
                    reply = json.loads(line)
                    if reply.get("id") == message["id"]:
                        return reply["result"]
                raise ValueError("Codex returned no configuration response")

        def timeout(_signal, _frame):
            raise TimeoutError("Codex did not return its marketplace configuration in time")

        signal.signal(signal.SIGALRM, timeout)
        signal.alarm(15)
        try:
            request({"id": 1, "method": "initialize", "params": {
                "clientInfo": {"name": "marketplace-installer", "version": "1"},
            }})
            request({"method": "initialized"})
            result = request({"id": 2, "method": "config/read", "params": {}})
            source = result["config"]["marketplaces"][name]
            if source["source_type"] != "git":
                raise ValueError("Codex returned inconsistent marketplace sources")
            return source
        finally:
            signal.alarm(0)
            server.terminate()
            try:
                server.wait(timeout=2)
            except subprocess.TimeoutExpired:
                server.kill()


def github_repo(value):
    # Match the complete host and repository, including SSH and HTTPS forms.
    match = re.fullmatch(
        r"(?:(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/))?"
        r"([\w.-]+/[\w.-]+?)(?:\.git)?/?", value, re.IGNORECASE,
    )
    return match.group(1).lower() if match else None


def compare(runtime, name, repo, local_path, ref):
    data = json.load(sys.stdin)
    rows = data if runtime == "claude" else data["marketplaces"]
    if not isinstance(rows, list):
        raise ValueError("unexpected marketplace list")
    matches = [row for row in rows if row["name"] == name]
    if not matches:
        return "add"
    if len(matches) != 1:
        raise ValueError("ambiguous marketplace registration")
    row = matches[0]
    if runtime == "claude":
        kind = row["source"]
        value = row.get("path") or row.get("repo") or row.get("url")
        registered_ref = row.get("ref")
    else:
        source = row["marketplaceSource"]
        kind, value = source["sourceType"], source["source"]
        if ref and kind == "git" and github_repo(value) == repo and "ref" not in source:
            source = codex_git_source(name)
            if github_repo(source["source"]) != repo:
                raise ValueError("Codex returned inconsistent marketplace sources")
        registered_ref = source.get("ref")

    if local_path and kind in ("directory", "local", "file") and isinstance(value, str):
        if os.path.realpath(value) == local_path:
            return "reuse"
    if not local_path and kind in ("github", "git") and isinstance(value, str):
        if github_repo(value) == repo and (not ref or registered_ref == ref):
            return "refresh"
    raise ValueError(f"{name} is registered from a different source or ref")


if __name__ == "__main__":
    try:
        print(compare(*sys.argv[1:]))
    except (KeyError, TypeError, ValueError, OSError) as error:
        sys.exit(f"Cannot verify {sys.argv[1]} marketplace: {error}. "
                 "Use a separate CODEX_HOME or CLAUDE_CONFIG_DIR for a different source or ref.")
