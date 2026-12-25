"""Project-only installer. Read answers as JSON on stdin; scan is read-only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import unicodedata

BASE = Path(__file__).resolve().parents[1]
NAME = 'project-agent-architecture'
VERSION = '1.2.0'
START = '<!-- agent-architecture:start -->'
END = '<!-- agent-architecture:end -->'
STATE = 'assets/install.json'
FILES = ('references/agent-instructions-and-knowledge-spec.md', 'references/design.md',
         'references/place.md', 'references/audit.md', 'assets/audit.md',
         'assets/decision.md', 'assets/design.md')
ENTRIES = ('AGENTS.md', 'CLAUDE.md', '.hermes.md', 'HERMES.md')
# Never a source or a target, even when named explicitly.
BLOCKED = {'.git', '.hg', '.svn', '.ssh', '.aws', '.gnupg', 'secrets', '.secrets',
           'node_modules', '.venv', '__pycache__', '.cache'}
# Usually generated, so scan does not descend; an explicitly confirmed path is accepted.
GENERATED = {'dist', 'build', 'vendor', 'coverage'}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(obj):
    return (json.dumps(obj, indent=2, ensure_ascii=False, sort_keys=True) + '\n').encode()


def plain(text, extra=''):
    """Letters, digits, combining marks and punctuation that is safe inside Markdown code spans."""
    return all(c.isalnum() or unicodedata.category(c)[0] == 'M' or c in "_ .@()+,-[]&'#!=~%" + extra
               for c in text)


def blocked(part):
    return part.lower() in BLOCKED or part.lower().startswith('.env')


def checked(root, rel):
    """Resolve a project-relative path. Links are followed only while they stay in the project."""
    require(isinstance(rel, str) and rel and rel == rel.strip(), 'Expected a relative path')
    if rel == '.':
        return root
    p = root
    for part in rel.split('/'):
        require(part not in ('', '.', '..') and not part.endswith((' ', '.')) and plain(part)
                and not blocked(part), f'Unsafe or unsupported path: {rel!r}')
        p = p / part
        require(p.exists() or not p.is_symlink(), f'Broken link: {rel}')
    real = p.resolve()
    require(real.is_relative_to(root), f'Link leaves the project: {rel}')
    require(not any(blocked(part) for part in real.relative_to(root).parts),
            f'Link leads to a blocked location: {rel}')
    return real


def scan(root):
    hints, links, skipped = [], {}, []
    result = {'candidates': hints, 'links': links, 'skipped': skipped, 'limit_reached': False}
    for parent, dirs, files in os.walk(root):
        folder = Path(parent)
        depth = len(folder.relative_to(root).parts)
        names = [(d, True) for d in sorted(dirs)] + [(f, False) for f in sorted(files)]
        descend = []
        for item, is_dir in names:
            path = folder/item
            if blocked(item) or (not is_dir and path.suffix.lower() not in ('.md', '.mdx', '.rst', '.mdc')):
                continue
            rel = path.relative_to(root).as_posix()
            if len(hints) + len(links) + len(skipped) >= 200:
                result['limit_reached'] = True
                return result
            try:
                real = checked(root, rel)
            except ValueError:
                skipped.append(rel)
                continue
            if path.is_symlink():
                links[rel] = real.relative_to(root).as_posix()
            elif is_dir and item.lower() in GENERATED:
                skipped.append(rel + '/')
            else:
                hints.append(rel + ('/' if is_dir else ''))
                if is_dir and depth < 3:
                    descend.append(item)
        dirs[:] = descend
    return result


def validate(root, cfg):
    require(isinstance(cfg, dict) and set(cfg) == {'entry', 'skills', 'bindings'},
            'Expected entry, skills and bindings')
    entry = checked(root, cfg['entry'])
    named = root / cfg['entry']
    require(named.name in ENTRIES and entry != root, 'Choose a supported project instruction file')
    require(entry.name in ENTRIES and entry.parent == named.parent.resolve(),
            f"{cfg['entry']} links to {entry.relative_to(root).as_posix()}; choose a real instruction file")
    require(entry.parent.is_dir(), 'Entry parent does not exist')
    local = checked(root, cfg['skills']) / NAME
    local = checked(root, local.relative_to(root).as_posix())
    require(not entry.is_relative_to(local) and not local.is_relative_to(entry), 'Overlapping targets')
    require(not local.is_relative_to(BASE) and not BASE.is_relative_to(local), 'Cannot install over the plugin itself')
    require(isinstance(cfg['bindings'], dict), 'Expected a map of labels to paths')
    for label, paths in cfg['bindings'].items():
        require(label.strip() and len(label) <= 75 and plain(label, '/') and isinstance(paths, list),
                'Invalid source label or path list')
        for ref in paths:
            p = checked(root, ref)
            require(p.is_file() or p.is_dir(), f'Missing project source: {ref}')
    return entry, local


def render(root, entry, local, cfg):
    route_path = Path(os.path.relpath(local/'SKILL.md', entry.parent)).as_posix()
    route = (f'{START}\n## Agent instruction architecture\n'
             'Before deciding where a rule, policy, skill or knowledge source belongs, and before designing, '
             'changing or auditing agent instructions, skill routing or knowledge indexes, '
             f'load `{NAME}` from `{route_path}` (relative to this file). '
             'Use its project map and the applicable workflow. Skip ordinary feature work and factual lookups. '
             'If unavailable, report the gap rather than claiming conformance.\n'+END)
    prefix = Path(os.path.relpath(root, local)).as_posix()
    header = f'''---
name: {NAME}
description: Place, design or audit this project's agent instructions, routes and knowledge sources using its confirmed paths. Skip ordinary application work.
metadata:
  version: "{VERSION}"
---

## Project map

Resolve project paths from `{prefix}` relative to this skill directory. Resolve package resources from the skill directory itself. Use only the matching sources, never ingest the entire map. Respect scope and verify the current source before acting. If a path disappears, ask for a replacement rather than inventing one.

- Instruction entry: `{cfg["entry"]}` (use the project context; never invoke this skill recursively)
- Skill collection: `{cfg["skills"]}`
'''
    for label, paths in sorted(cfg['bindings'].items()):
        targets = ', '.join(f'`{s}`' for s in paths) or 'not configured; ask if required'
        header += f'- {label}: {targets}\n'
    text = (BASE/'SKILL.md').read_text(encoding='utf-8')
    body = text[text.index('# Agent architecture\n'):]
    generated = {rel:(BASE/rel).read_bytes() for rel in FILES}
    generated['SKILL.md'] = (header+'\n'+body).encode()
    generated[STATE] = encode({'kit': VERSION, 'answers':cfg, 'route':route,
                               'files':{k:digest(v) for k,v in generated.items()}})
    return route, generated


def release(version):
    return tuple(int(n) for n in version.split('.'))


def plan(root, cfg):
    entry, local = validate(root, cfg)
    route, generated = render(root, entry, local, cfg)
    dest = {checked(root, (local/k).relative_to(root).as_posix()):v for k,v in generated.items()}
    require(all(p.is_relative_to(local) for p in dest), 'A link inside the local skill leads outside it')
    raw = entry.read_bytes() if entry.exists() else b''
    text = raw.decode('utf-8')
    state = local / STATE
    if local.exists():
        require(state.is_file(), 'Local skill already exists without a managed installation. Stop and reconcile.')
        prior = json.loads(state.read_bytes())
        require(prior['answers']['entry'] == cfg['entry'] and prior['answers']['skills'] == cfg['skills'],
                'Target moved; review the previous route before migration')
        require(release(prior['kit']) <= release(VERSION),
                f"Installed by a newer version ({prior['kit']}); update this plugin first")
        for k, expected in prior['files'].items():
            p = checked(root, (local/k).relative_to(root).as_posix())
            require(p.is_relative_to(local) and p != local, f'Managed file outside the skill: {k}')
            require(p.is_file() and digest(p.read_bytes()) == expected, f'Local edit or missing file: {k}')
            # A file this version no longer ships is removed; None marks a deletion.
            dest.setdefault(p, None)
        for k in set(generated) - set(prior['files']) - {STATE}:
            require(not (local/k).exists(), f'Unmanaged file is in the way: {k}')
        require(text.count(START) == text.count(END) == 1, 'Missing or duplicate route markers')
        a = text.index(START)
        b = text.index(END)+len(END)
        require(text[a:b].replace('\r\n','\n') == prior['route'], 'Local route was edited; reconcile first')
        prefix, suffix = text[:a], text[b:]
    else:
        require(START not in text and END not in text and NAME not in text,
                'Existing or incomplete route; inspect before installing')
        sep = '\r\n' if '\r\n' in text else '\n'
        prefix = text + ('' if not text or text.endswith(sep+sep) else sep if text.endswith(sep) else sep+sep)
        suffix = sep
    sep = '\r\n' if '\r\n' in text else '\n'
    dest[entry] = (prefix+route.replace('\n',sep)+suffix).encode()
    before = {p:p.read_bytes() if p.exists() else None for p in dest}
    delta = {p:v for p,v in dest.items() if before[p] != v}
    revisions = [(str(p), digest(before[p]) if before[p] is not None else None,
                  digest(v) if v is not None else None) for p,v in dest.items()]
    info = {'answers':cfg,'route':route,
            'changes':[p.relative_to(root).as_posix() for p,v in delta.items() if v is not None],
            'removals':[p.relative_to(root).as_posix() for p,v in delta.items() if v is None],
            'token':digest(encode(revisions))}
    return info, delta, before


def replace(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
        tmp = Path(f.name)
        f.write(data)
    try:
        tmp.chmod((path.stat().st_mode & 0o777) if path.exists() else 0o644)
        os.replace(tmp,path)
    finally:
        tmp.unlink(missing_ok=True)


def apply(root, cfg, delta, before):
    done = []
    try:
        for p, value in delta.items():
            checked(root, p.relative_to(root).as_posix())
            require((p.read_bytes() if p.exists() else None) == before[p], 'Target changed during setup')
            if value is None:
                p.unlink()
            else:
                replace(p, value)
            done.append(p)
        require(not plan(root,cfg)[1], 'Verification failed')
    except Exception:
        for p in reversed(done):
            if delta[p] is None:
                if not p.exists():
                    replace(p, before[p])
            elif p.is_file() and not p.is_symlink() and p.read_bytes() == delta[p]:
                if before[p] is None:
                    p.unlink()
                else:
                    replace(p, before[p])
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=('scan','plan','apply','check'))
    parser.add_argument('--root',type=Path,required=True)
    parser.add_argument('--approve')
    args = parser.parse_args()
    root = args.root.resolve(strict=True)
    require(root.is_dir() and root != root.parent, 'Choose the intended project')
    if args.action == 'scan':
        return scan(root)
    cfg = json.load(sys.stdin)
    info, delta, before = plan(root,cfg)
    if args.action == 'apply':
        require(args.approve == info['token'], 'Missing or stale approval; preview again')
        apply(root,cfg,delta,before)
        info['verified'] = True
    if args.action == 'check':
        require(not delta, 'Installation differs from the requested state')
        info['verified'] = True
    return info


if __name__ == '__main__':
    try:
        print(json.dumps(main(),ensure_ascii=False,indent=2))
    except (ValueError, OSError, KeyError, TypeError, AttributeError) as exc:
        sys.exit(f'Setup stopped: {exc}')
