"""Run the setup helper against throwaway projects, as an agent does: through its command line."""
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
import unittest

PLUGIN = Path(__file__).resolve().parents[1]
REPO = PLUGIN.parents[1]
SKILL = PLUGIN / 'skills/agent-architecture'
NAME = 'project-agent-architecture'


class Setup(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name).resolve()
        self.root = self.tmp / 'project'
        self.write('AGENTS.md', '# Rules\n\nkeep me')
        self.write('docs/index.md')
        self.skills = '.claude/skills'
        self.local = self.root / self.skills / NAME

    def write(self, rel, text='x\n'):
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')
        return path

    def config(self, *sources, entry='AGENTS.md', skills=None):
        return {'entry': entry, 'skills': skills or self.skills, 'bindings': {'Knowledge': list(sources)}}

    def run_helper(self, action, cfg=None, *args, kit=SKILL):
        return subprocess.run([sys.executable, '-I', '-B', str(kit/'scripts/setup_project.py'), action,
                               '--root', str(self.root), *args], input=json.dumps(cfg), encoding='utf-8',
                              capture_output=True)

    def ok(self, *args, **kw):
        result = self.run_helper(*args, **kw)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def refused(self, reason, *args, **kw):
        before = self.snapshot()
        result = self.run_helper(*args, **kw)
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertIn(reason, result.stderr)
        self.assertNotIn('Traceback', result.stderr)
        self.assertEqual(self.snapshot(), before)

    def install(self, cfg, kit=SKILL):
        return self.ok('apply', cfg, '--approve', self.ok('plan', cfg, kit=kit)['token'], kit=kit)

    def snapshot(self):
        return {str(p.relative_to(self.root)): p.read_bytes() for p in self.root.rglob('*') if p.is_file()}

    def next_kit(self, version='1.3.0', add=None, drop=None):
        kit = self.tmp / ('kit-' + version)
        shutil.copytree(SKILL, kit)
        script = kit / 'scripts/setup_project.py'
        text = script.read_text(encoding='utf-8')
        text = re.sub(r"^VERSION = .*$", f"VERSION = '{version}'", text, flags=re.M)
        if add:
            (kit/add).write_text('new\n', encoding='utf-8')
            text = text.replace("FILES = (", f"FILES = ('{add}', ")
        if drop:
            self.assertIn(f"'{drop}'", text)
            text = re.sub(re.escape(f"'{drop}'") + r",?\s*", '', text)
        script.write_text(text, encoding='utf-8')
        return kit

    def test_install_adds_skill_and_route_and_keeps_user_text(self):
        cfg = self.config('docs/index.md')
        self.assertTrue(self.install(cfg)['verified'])
        entry = (self.root/'AGENTS.md').read_text(encoding='utf-8')
        self.assertTrue(entry.startswith('# Rules\n\nkeep me\n\n<!-- agent-architecture:start -->'))
        route = re.search(r'from `([^`]+)`', entry).group(1)
        text = (self.root/route).read_text(encoding='utf-8')
        self.assertIn(f'name: {NAME}', text)
        self.assertIn('- Knowledge: `docs/index.md`', text)
        for link in re.findall(r'\]\(([^)#]+)\)', text):
            self.assertTrue((self.local/link).is_file(), link)
        self.assertEqual(self.ok('check', cfg)['changes'], [])

    def test_missing_entry_is_created(self):
        (self.root/'AGENTS.md').unlink()
        self.install(self.config())
        self.assertIn(NAME, (self.root/'AGENTS.md').read_text(encoding='utf-8'))

    def test_crlf_is_preserved(self):
        (self.root/'AGENTS.md').write_bytes(b'# Rules\r\n')
        self.install(self.config())
        self.assertNotIn(b'\n', (self.root/'AGENTS.md').read_bytes().replace(b'\r\n', b''))

    def test_plan_and_scan_write_nothing(self):
        before = self.snapshot()
        self.ok('plan', self.config('docs/index.md'))
        self.ok('scan')
        self.assertEqual(self.snapshot(), before)

    def test_apply_needs_the_current_token(self):
        cfg = self.config()
        self.refused('stale approval', 'apply', cfg, '--approve', 'wrong')
        token = self.ok('plan', cfg)['token']
        self.write('AGENTS.md', 'changed\n')
        self.refused('stale approval', 'apply', cfg, '--approve', token)

    def test_rebind_changes_paths(self):
        self.install(self.config('docs/index.md'))
        self.write('docs/new.md')
        self.install(self.config('docs/new.md'))
        text = (self.local/'SKILL.md').read_text(encoding='utf-8')
        self.assertIn('`docs/new.md`', text)
        self.assertNotIn('`docs/index.md`', text)

    def test_local_edits_stop_the_update(self):
        cfg = self.config()
        self.install(cfg)
        skill = self.local/'SKILL.md'
        original = skill.read_bytes()
        skill.write_bytes(original + b'mine\n')
        self.refused('Local edit', 'plan', cfg)
        skill.write_bytes(original)
        entry = self.root/'AGENTS.md'
        entry.write_text(entry.read_text(encoding='utf-8').replace('Skip ordinary', 'Do ordinary'), encoding='utf-8')
        self.refused('Local route was edited', 'plan', cfg)

    def test_unmanaged_skill_is_not_overwritten(self):
        self.write(f'{self.skills}/{NAME}/SKILL.md', 'mine\n')
        self.refused('without a managed installation', 'plan', self.config())

    def test_upgrade_adds_and_removes_files(self):
        cfg = self.config('docs/index.md')
        self.install(cfg)
        kit = self.next_kit(add='references/new.md', drop='assets/design.md')
        plan = self.ok('plan', cfg, kit=kit)
        base = f'{self.skills}/{NAME}/'
        self.assertIn(base+'references/new.md', plan['changes'])
        self.assertEqual(plan['removals'], [base+'assets/design.md'])
        self.install(cfg, kit=kit)
        self.assertTrue((self.local/'references/new.md').is_file())
        self.assertFalse((self.local/'assets/design.md').exists())
        self.assertTrue(self.ok('check', cfg, kit=kit)['verified'])

    def test_upgrade_keeps_edited_or_unmanaged_files(self):
        cfg = self.config()
        self.install(cfg)
        kit = self.next_kit(add='references/new.md', drop='assets/design.md')
        mine = self.write(f'{self.skills}/{NAME}/references/new.md', 'mine\n')
        self.refused('Unmanaged file is in the way', 'plan', cfg, kit=kit)
        mine.unlink()
        (self.local/'assets/design.md').write_text('mine\n', encoding='utf-8')
        self.refused('Local edit', 'plan', cfg, kit=kit)

    def test_older_plugin_does_not_downgrade(self):
        cfg = self.config()
        self.install(cfg, kit=self.next_kit('1.10.0'))
        self.refused('newer version', 'plan', cfg)

    def test_failed_apply_restores_every_file(self):
        cfg = self.config()
        self.install(cfg)
        kit = self.next_kit(add='references/new.md', drop='assets/design.md')
        script = kit/'scripts/setup_project.py'
        text = script.read_text(encoding='utf-8')
        broken = text.replace('require(not plan(root,cfg)[1], ', 'require(False, ')
        self.assertNotEqual(text, broken)
        script.write_text(broken, encoding='utf-8')
        token = self.ok('plan', cfg, kit=kit)['token']
        self.refused('Verification failed', 'apply', cfg, '--approve', token, kit=kit)

    def test_recorded_state_cannot_delete_outside_the_skill(self):
        cfg = self.config()
        self.install(cfg)
        state = self.local/'assets/install.json'
        data = json.loads(state.read_text(encoding='utf-8'))
        for name in ('../../../docs/index.md', str(self.root/'docs/index.md')):
            data['files'] = {name: 'x'}
            state.write_text(json.dumps(data), encoding='utf-8')
            self.refused('Setup stopped', 'plan', cfg)

    def test_ordinary_paths_are_accepted(self):
        paths = ['docs/build/a.md', 'vendor/guide.md', 'docs/R&D/a.md', "docs/it's.md", 'Документы/правила.md',
                 'docs/' + unicodedata.normalize('NFD', 'край.md')]
        for path in paths:
            self.write(path)
        self.install(self.config(*paths))

    def test_unsafe_paths_are_rejected(self):
        for path in ('../x.md', '/etc/hosts', 'docs//index.md', '.git/config', '.env.local', 'secrets/a.md',
                     'docs/a`b.md', 'docs/a\nb.md', 'docs/<!--.md', ''):
            with self.subTest(path=path):
                self.refused('Setup stopped', 'plan', self.config(path))
        self.refused('Missing project source', 'plan', self.config('docs/none.md'))
        self.refused('supported project instruction file', 'plan', self.config(entry='docs/index.md'))

    def test_linked_skill_directory_is_followed(self):
        (self.root/'.agents/skills').mkdir(parents=True)
        (self.root/'.claude').mkdir()
        (self.root/'.claude/skills').symlink_to('../.agents/skills')
        cfg = self.config('docs/index.md')
        self.install(cfg)
        self.assertTrue((self.root/'.agents/skills'/NAME/'SKILL.md').is_file())
        self.assertTrue((self.root/'.claude/skills').is_symlink())
        self.assertTrue(self.ok('check', cfg)['verified'])
        self.assertEqual(self.ok('scan')['links'], {'.claude/skills': '.agents/skills'})

    def test_linked_entry_is_updated_in_place(self):
        (self.root/'CLAUDE.md').symlink_to('AGENTS.md')
        self.install(self.config(entry='CLAUDE.md'))
        self.assertTrue((self.root/'CLAUDE.md').is_symlink())
        self.assertIn(NAME, (self.root/'AGENTS.md').read_text(encoding='utf-8'))

    def test_escaping_links_are_rejected(self):
        outside = self.tmp/'outside'
        outside.mkdir()
        (self.root/'out').symlink_to(outside)
        (self.root/'gone').symlink_to('nowhere')
        (self.root/'.git').mkdir()
        (self.root/'git').symlink_to('.git')
        self.refused('leaves the project', 'plan', self.config('out'))
        self.refused('leaves the project', 'plan', self.config(skills='out'))
        self.refused('Broken link', 'plan', self.config('gone'))
        self.refused('blocked location', 'plan', self.config('git'))

    def test_link_inside_the_skill_cannot_redirect_writes(self):
        cfg = self.config()
        self.install(cfg)
        shutil.move(self.local/'references', self.root/'docs/references')
        (self.local/'references').symlink_to(self.root/'docs/references')
        self.refused('leads outside it', 'plan', cfg)

    def test_scan_reports_skipped_paths(self):
        self.write('build/out.md')
        self.write('docs/a$b.md')
        self.write('.env.md')
        self.write('node_modules/x/README.md')
        result = self.ok('scan')
        self.assertIn('docs/index.md', result['candidates'])
        self.assertEqual(sorted(result['skipped']), ['build/', 'docs/a$b.md'])


class Package(unittest.TestCase):
    def test_versions_and_names_agree(self):
        manifests = [json.loads((PLUGIN/d/'plugin.json').read_text(encoding='utf-8'))
                     for d in ('.claude-plugin', '.codex-plugin')]
        for path in ('.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json'):
            if (REPO/path).is_file():  # absent when the plugin runs from an installed copy
                plugins = json.loads((REPO/path).read_text(encoding='utf-8'))['plugins']
                manifests += [p for p in plugins if p['name'] == PLUGIN.name]
                self.assertIn(PLUGIN.name, [p['name'] for p in plugins])
        version = manifests[0]['version']
        for manifest in manifests:
            self.assertEqual((manifest['name'], manifest['version'], manifest['description']),
                             ('agent-architecture', version, manifests[0]['description']))
        self.assertIn(f'version: "{version}"', (SKILL/'SKILL.md').read_text(encoding='utf-8'))
        self.assertIn(f"VERSION = '{version}'", (SKILL/'scripts/setup_project.py').read_text(encoding='utf-8'))
        self.assertIn(f'## {version}\n', (PLUGIN/'CHANGELOG.md').read_text(encoding='utf-8'))

    def test_local_links_resolve(self):
        for page in PLUGIN.rglob('*.md'):
            for link in re.findall(r'\]\(([^)#]+)(?:#[^)]*)?\)', page.read_text(encoding='utf-8')):
                if '://' not in link and not link.startswith('../../'):
                    self.assertTrue((page.parent/link).exists(), f'{page}: {link}')


if __name__ == '__main__':
    unittest.main()
