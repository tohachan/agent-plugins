import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { validateProfile } from '../../../profiles/validate.mjs';

const names = ['ink', 'paper', 'action'];
const modes = ['light', 'dark'];
const selectors = { light: ':root', dark: '.dark' };
const open = '<!-- token projection -->', close = '<!-- end token projection -->';

function assertSlot(guide) {
  const start = guide.indexOf(open), end = guide.indexOf(close);
  assert.ok(start >= 0 && end > start && guide.lastIndexOf(open) === start && guide.lastIndexOf(close) === end,
    'Expected one named token projection slot in the guide');
  return [start + open.length, end];
}

function readCss(css, postcss, tailwind) {
  const sheet = postcss.parse(css);
  const colors = {};
  for (const mode of modes) {
    const roots = sheet.nodes.filter(node => node.type === 'rule' && node.selector === selectors[mode]);
    assert.equal(roots.length, 1, 'Expected one ' + selectors[mode] + ' rule');
    colors[mode] = {};
    for (const name of names) {
      const prop = '--tone-' + name;
      const decls = roots[0].nodes.filter(node => node.type === 'decl' && node.prop === prop);
      assert.equal(decls.length, 1, 'Expected one ' + prop + ' in ' + selectors[mode]);
      const value = decls[0].value;
      const reference = /^var\(--tone-(\w+)\)$/.exec(value);
      colors[mode][name] = reference ? '{colors.' + mode + '.' + reference[1] + '}' : value;
    }
  }
  if (tailwind) {
    const integrations = sheet.nodes.filter(node => node.type === 'atrule' && node.name === 'theme' && node.params === 'inline');
    for (const name of names) {
      const declarations = integrations.flatMap(node => node.nodes ?? []).filter(node => node.prop === '--color-' + name);
      assert.equal(declarations.length, 1, 'Missing or duplicate Tailwind mapping for ' + name);
      assert.equal(declarations[0].value, 'var(--tone-' + name + ')', 'Tailwind mapping for ' + name);
    }
  }
  return colors;
}

function renderCss(colors, tailwind) {
  const blocks = modes.map(mode => {
    const values = names.map(name => {
      const value = colors[mode]?.[name];
      const reference = typeof value === 'string' && /^\{colors\.(light|dark)\.(\w+)\}$/.exec(value);
      if (reference) {
        assert.ok(reference[1] === mode && names.includes(reference[2]), 'Unsupported alias ' + value);
        const seen = new Set([name]);
        let alias = reference[2];
        while (alias) {
          assert.ok(!seen.has(alias), 'Cyclic alias ' + value);
          seen.add(alias);
          alias = /^\{colors\.\w+\.(\w+)\}$/.exec(colors[mode][alias])?.[1];
        }
        return '  --tone-' + name + ': var(--tone-' + reference[2] + ');';
      }
      assert.match(value ?? '', /^#[a-f\d]{6}$/i, 'Expected six-digit color for ' + mode + '.' + name);
      return '  --tone-' + name + ': ' + value + ';';
    });
    return selectors[mode] + ' {\n' + values.join('\n') + '\n}';
  });
  if (tailwind) blocks.push('@theme inline {\n' + names.map(name => '  --color-' + name + ': var(--tone-' + name + ');').join('\n') + '\n}');
  return blocks.join('\n\n') + '\n';
}

// Render the derived side. Consumers choose one owner and review its generated diff.
export function project({ owner, guide, css, tailwind = false, dependencyRoot = process.cwd() }) {
  const require = createRequire(path.resolve(dependencyRoot, 'package.json'));
  const yaml = require('js-yaml');
  const [start, end] = assertSlot(guide);
  if (owner === 'guide') {
    const block = /^\s*```yaml\r?\n([\s\S]*?)\r?\n```\s*$/.exec(guide.slice(start, end));
    assert.ok(block, 'Expected a YAML block in the token projection slot');
    const { colors } = yaml.load(block[1], { schema: yaml.JSON_SCHEMA });
    return renderCss(colors, tailwind);
  }
  assert.equal(owner, 'css', 'Select guide or css as the token owner');
  const colors = readCss(css, require('postcss'), tailwind);
  renderCss(colors, false); // Validate supported colors, aliases and cycles in both directions.
  const block = '\n```yaml\n' + yaml.dump({ colors }, { lineWidth: -1 }) + '```\n';
  return guide.slice(0, start) + block + guide.slice(end);
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: {
      owner: { type: 'string' }, profile: { type: 'string', default: 'profile.json' },
      tailwind: { type: 'boolean' }, check: { type: 'boolean' },
    } });
    const file = path.resolve(values.profile), root = path.dirname(file);
    const profile = validateProfile(JSON.parse(readFileSync(file, 'utf8')), root);
    assert.ok(profile.modules.includes('tokens') && profile.modules.includes('ui'), 'Enable tokens and ui for this example');
    const read = filename => {
      assert.ok(typeof filename === 'string' && !path.isAbsolute(filename) && !filename.split(/[\\\\/]/).includes('..'),
        'Expected a project-relative artifact');
      return readFileSync(path.join(root, filename), 'utf8');
    };
    const guide = read(profile.settings.ui.designGuide);
    const css = values.owner === 'css' || values.check ? read(profile.settings.tokens.themeFile) : '';
    const result = project({ owner: values.owner, guide, css, tailwind: values.tailwind,
      dependencyRoot: process.env.FE_CHECK_DEPENDENCIES ?? root });
    if (values.check) assert.equal(values.owner === 'guide' ? css : guide, result, 'Token projection drift');
    else process.stdout.write(result);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
