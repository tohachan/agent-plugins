import path from 'node:path';
import defaults from './example.json' with { type: 'json' };

import { validateProfileShape } from '../profiles/validate-shape.mjs';

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(label + ' must be an object');
}

function allowedKeys(value, template, label) {
  object(value, label);
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(template, key)) throw new Error('Unknown ' + label + ' option ' + key);
  }
}

function strings(value, label) {
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || !item)) {
    throw new TypeError(label + ' must be an array of nonempty strings');
  }
}

function directory(value, label) {
  if (typeof value !== 'string' || !value || path.isAbsolute(value) ||
      value.split('/').some(part => !part || part === '..') || /[\\*{}[\]?!]/u.test(value)) {
    throw new TypeError(label + ' must name a project-relative directory');
  }
}

function boolean(value, label) {
  if (typeof value !== 'boolean') throw new TypeError(label + ' must be a boolean');
}

export function resolveChecks(profile, projectRoot) {
  validateProfileShape(profile);
  if (typeof projectRoot !== 'string' || !path.isAbsolute(projectRoot)) throw new Error('Pass an absolute projectRoot');
  const guide = profile.settings?.ui?.designGuide;
  if (guide !== undefined) {
    directory(guide, 'settings.ui.designGuide');
    if (!/\.md$/i.test(guide) || /[\x00-\x1f:#]/.test(guide)) throw new Error('settings.ui.designGuide must name a project-relative Markdown file');
  }
  const policy = profile.settings?.ui?.componentFiles;
  for (const [file, exception] of Object.entries(policy?.exceptions ?? {})) {
    directory(file, 'componentFiles exception');
    if (file.includes(':') || file.split('/').includes('.') || !path.extname(file)) {
      throw new Error('componentFiles exceptions must name exact project-relative files: ' + file);
    }
    if (!exception.maxLines && !exception.components?.length) {
      throw new Error('Specify the component names or line limit for ' + file);
    }
  }
  const entry = profile.settings?.architecture?.publicEntry ?? 'index.ts';
  if (!/^[A-Za-z0-9_-]+(?:\.[cm]?[jt]sx?)?$/.test(entry)) throw new Error('publicEntry must name a single JS or TS entry module');
  const entryStem = entry.replace(/\.[cm]?[jt]sx?$/, '');
  const options = profile.checks ?? {};
  allowedKeys(options, defaults, 'checks');
  const checks = { ...defaults, ...options };
  for (const name of ['sourceDir', 'uiDir', 'apiDir', 'utilsDir']) directory(checks[name], name);
  object(checks.aliases, 'aliases');
  const aliases = Object.entries(options.aliases ?? { '@/': checks.sourceDir }).map(([prefix, target]) => {
    if (prefix === '/' || !prefix.endsWith('/') || prefix.startsWith('.')) throw new Error('Alias prefixes must end in /');
    directory(target, 'alias target');
    return [prefix, path.resolve(projectRoot, target)];
  }).sort(([a], [b]) => b.length - a.length);
  for (const name of ['layers', 'slicedLayers', 'compositionLayers', 'domainLayers', 'featureLayers',
    'helperSegments', 'fixtures', 'generated', 'ignores']) strings(checks[name], name);
  for (const name of ['layers', 'helperSegments']) {
    for (const segment of checks[name]) {
      if (!/^[a-zA-Z0-9._-]+$/.test(segment) || ['.', '..'].includes(segment)) throw new Error('Invalid ' + name + ' segment ' + segment);
    }
  }
  if (new Set(checks.layers).size !== checks.layers.length) throw new Error('Duplicate layers');
  for (const name of ['slicedLayers', 'compositionLayers', 'domainLayers', 'featureLayers']) {
    for (const layer of checks[name]) if (!checks.layers.includes(layer)) throw new Error(name + ' contains unknown layer ' + layer);
  }
  boolean(checks.checkClasses, 'checkClasses');
  // Profiles written before technology bindings used UI to select React integrations.
  const legacy = profile.technologies === undefined;
  const react = legacy ? profile.modules.includes('ui') : profile.technologies.view === 'react';
  checks.reactHooks = options.reactHooks ?? react;
  checks.jsxAccessibility = react;
  checks.rtkQuery = legacy || profile.technologies.query === 'rtk-query';
  boolean(checks.reactHooks, 'reactHooks');
  checks.specSuffixes = options.specSuffixes ?? (profile.modules.includes('typescript') ? defaults.specSuffixes : ['.spec.js', '.spec.jsx']);
  strings(checks.specSuffixes, 'specSuffixes');
  if (!checks.specSuffixes.length || checks.specSuffixes.some(suffix => !/^\.[a-zA-Z0-9.]+$/.test(suffix))) throw new Error('Invalid specSuffixes');
  if (!/^[a-zA-Z0-9_-]+$/.test(checks.featureApiSegment)) throw new Error('Invalid featureApiSegment');
  const custom = options.controls ?? {};
  allowedKeys(custom, defaults.controls, 'controls');
  const controls = { ...defaults.controls, ...custom };
  for (const name of ['inputs', 'elements']) {
    object(controls[name], name);
    if (Object.values(controls[name]).some(value => typeof value !== 'string' || !value)) throw new Error('Invalid component name in ' + name);
  }
  for (const name of ['inputFallback', 'confirmation']) {
    if (controls[name] !== null && (typeof controls[name] !== 'string' || !controls[name])) throw new Error('Invalid ' + name);
  }
  allowedKeys(controls.select, defaults.controls.select, 'select');
  controls.select = { ...defaults.controls.select, ...controls.select };
  boolean(controls.select.multiple, 'select.multiple');
  boolean(controls.select.listbox, 'select.listbox');
  return { ...checks, projectRoot, entryStem, componentFiles: policy, source: path.resolve(projectRoot, checks.sourceDir), controls, aliases };
}
