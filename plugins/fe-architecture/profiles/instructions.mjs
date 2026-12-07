import { createHash } from 'node:crypto';

const digest = text => createHash('sha256').update(text).digest('hex');
// Compare semantic object contents across harmless JSON formatting and key reordering.
function sortedKeys(_key, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
}

const skills = {
  architecture: ['architecture', 'routes', 'ssr', 'state', 'typescript'],
  api: ['api', 'codegen'],
  ui: ['ui', 'tokens', 'i18n', 'storybook'],
  testing: ['testing', 'routes', 'ssr', 'api', 'storybook', 'performance'],
  'slice-docs': ['slice-docs'],
};

export function agentPolicy(profile) {
  const modules = new Set(profile.modules);
  const revision = digest(JSON.stringify(profile, sortedKeys));
  const lines = ['## Frontend architecture', '<!-- Profile SHA-256: ' + revision + ' -->', '',
    'Read the nearest [frontend-architecture.json](frontend-architecture.json) before editing. A nested profile owns its package.',
    'Follow the profile’s enabled modules and the actual public callers in this project.'];
  const activeSkills = Object.keys(skills).filter(name => skills[name].some(module => modules.has(module)));
  if (activeSkills.length) lines.push('Apply the relevant installed skills during ordinary edits and reviews: ' +
    activeSkills.map(skill => '`fe-architecture:' + skill + '`').join(', ') + '.');
  if (modules.has('ui') && profile.settings?.ui?.designGuide) lines.push('Read the relevant section of the design guide at ' + profile.settings.ui.designGuide + ' before changing visual choices.');
  if (modules.has('ui')) lines.push('Use the matching shared UI primitive through its public entry whenever its behavior and accessibility fit.');
  if (modules.has('ui')) lines.push('Before adding a component, use the UI skill to find and use a matching local generator or template, or create a reusable template from comparable local components and callers.');
  if (modules.has('ui') && profile.settings?.ui?.componentFiles) lines.push('Keep one top-level component per implementation file and enforce the configured physical line limit and exact-file exceptions.');
  if (modules.has('workflow')) lines.push('For a requested delivery stage use its fe-architecture skill: specify, clarify, plan, tasks, analyze, implement or constitution.');
  if (modules.has('operations')) lines.push('Use the configured runtime, lockfile and verification commands.');
  for (const [name, command] of Object.entries(profile.commands ?? {})) {
    // Commands stay literal even when a shell command contains Markdown syntax.
    const backticks = command.match(/`+/g) ?? [];
    const fence = '`'.repeat(1 + Math.max(0, ...backticks.map(run => run.length)));
    if (/[\r\n]/.test(command)) {
      const blockFence = fence.padEnd(3, '`');
      lines.push('- ' + name, '', '  ' + blockFence + 'sh', ...command.split(/\r?\n/).map(line => '  ' + line), '  ' + blockFence);
    } else {
      lines.push('- ' + name + ': ' + fence + ' ' + command + ' ' + fence);
    }
  }
  const body = lines.join('\n');
  if (/<!-- fe-architecture:(?:begin|end)\b/.test(body)) throw new Error('The profile contains a reserved managed-block marker.');
  return body;
}

const begin = '<!-- fe-architecture:begin sha256=';
const end = '<!-- fe-architecture:end -->';

// Claude ignores imports inside Markdown examples and strips block comments.
function inspectMarkdown(text) {
  let fence = '';
  let comment = false;
  let importsAgents = false;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (fence) {
      const close = /^ {0,3}(`+|~+)[ \t]*$/.exec(line);
      if (close?.[1].startsWith(fence)) fence = '';
      continue;
    }
    if (!comment) {
      const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
        fence = open[1];
        continue;
      }
      if (/^@(?:\.\/)?AGENTS\.md[ \t]*$/.test(line)) importsAgents = true;
    }
    for (const [token] of line.matchAll(/<!--|-->/g)) {
      if (token === '<!--') comment = true;
      else comment = false;
    }
  }
  return { importsAgents, openBlock: Boolean(fence || comment) };
}

export function updateInstructions(current, body, filename) {
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  const newBlock = [begin + digest(body) + ' -->', body, end].join('\n').replaceAll('\n', eol);
  const occurrences = [...current.matchAll(/<!-- fe-architecture:(?:begin|end)\b/g)];
  if (!occurrences.length) {
    const markdown = inspectMarkdown(current);
    if (filename === 'CLAUDE.md' && markdown.importsAgents) return current;
    if (markdown.openBlock) {
      const prefix = current.startsWith('\uFEFF') ? '\uFEFF' : '';
      return prefix + newBlock + eol + eol + current.slice(prefix.length);
    }
    const separator = !current || current === '\uFEFF' ? '' : current.endsWith('\n') ? eol : eol + eol;
    return current + separator + newBlock + eol;
  }
  const block = /(?:^|(?<=\n)|(?<=^\uFEFF))<!-- fe-architecture:begin sha256=([a-f0-9]{64}) -->\r?\n([\s\S]*?)\r?\n<!-- fe-architecture:end -->(?=\r?\n|$)/.exec(current);
  if (occurrences.length !== 2 || !block || digest(block[2].replaceAll('\r\n', '\n')) !== block[1]) {
    throw new Error(filename + ': conflicting or manually edited managed block. Move local instructions outside the block and restore its generated text, or remove both markers and the block before regenerating.');
  }
  if (inspectMarkdown(current.slice(0, block.index)).openBlock) {
    throw new Error(filename + ': managed instructions are inside a Markdown code block or comment. Move the managed block into the document body.');
  }
  return current.slice(0, block.index) + newBlock + current.slice(block.index + block[0].length);
}
