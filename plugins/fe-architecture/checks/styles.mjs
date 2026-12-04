import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { validateProfile } from '../profiles/validate.mjs';

const colorProperty = /^(?:color|background(?:-color)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?-color|outline-color|fill|stroke)$/;
const dimensionProperty = /^(?:gap|(?:row|column)-gap|margin(?:-[a-z-]+)?|padding(?:-[a-z-]+)?|border(?:-[a-z-]+)?-radius|font-size|line-height)$/;
const color = /^(?:#[a-f\d]{3,8}\b|(?:rgba?|hsla?|hwb|lch|lab|oklch|oklab|color)\()/i;
const length = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|pt)$/i;

export function checkStylesheets(profile, projectRoot, { files, properties, dependencyRoot = projectRoot } = {}) {
  validateProfile(profile, projectRoot);
  if (!profile.modules.includes('tokens')) return [];
  assert.ok(Array.isArray(files) && files.length && files.every(pattern => typeof pattern === 'string' &&
    pattern && !path.isAbsolute(pattern) && !pattern.split(/[\\/]/).includes('..')), 'Supply project-relative CSS file globs');
  if (properties !== undefined) assert.ok(Array.isArray(properties) && properties.every(name => typeof name === 'string' && name),
    'Supply CSS property names');
  const paths = globSync(files, { cwd: projectRoot, exclude: ['**/node_modules/**'] }).sort();
  assert.ok(paths.length, 'No CSS files matched the configured inventory');
  const postcss = createRequire(path.resolve(dependencyRoot, 'package.json'))('postcss');
  const theme = profile.settings?.tokens?.themeFile;
  const failures = [];
  for (const file of paths) {
    const source = path.join(projectRoot, file);
    const sheet = postcss.parse(readFileSync(source, 'utf8'), { from: source });
    sheet.walkDecls(declaration => {
      const prop = declaration.prop.toLowerCase();
      const custom = prop.startsWith('--');
      if (custom && theme && path.resolve(projectRoot, theme) === source) return;
      if (properties && !properties.includes(declaration.prop)) return;
      const terms = postcss.list.space(declaration.value);
      const checkColor = custom || colorProperty.test(prop);
      const checkLength = custom || dimensionProperty.test(prop);
      const literal = terms.find(value => (checkColor && color.test(value)) || (checkLength && length.test(value)));
      if (literal) failures.push(file + ':' + declaration.source.start.line + ' ' + declaration.prop + ' uses ' + literal);
    });
  }
  assert.equal(failures.length, 0, 'Use semantic tokens for fixed CSS values:\n' + failures.join('\n'));
  return paths;
}
