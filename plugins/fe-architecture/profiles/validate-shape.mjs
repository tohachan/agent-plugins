import schema from './schema.json' with { type: 'json' };

// The local schema uses this subset of JSON Schema; editors can read it directly.
function check(value, rule, location) {
  const fail = message => { throw new TypeError(location + ' ' + message); };
  if ('const' in rule && value !== rule.const) fail('must equal ' + rule.const);
  if (rule.enum && !rule.enum.includes(value)) fail('has unknown value ' + JSON.stringify(value));
  const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (rule.type) {
    const types = [rule.type].flat();
    if (!types.includes(kind) && !(types.includes('integer') && Number.isInteger(value))) {
      fail('must have type ' + types.join(' or '));
    }
  }
  if (kind === 'string' && value.length < (rule.minLength ?? 0)) fail('must be nonempty');
  if (kind === 'string' && rule.pattern && !new RegExp(rule.pattern).test(value)) fail('has invalid format');
  if (kind === 'number' && (!Number.isFinite(value) || value < (rule.minimum ?? -Infinity) ||
      value <= (rule.exclusiveMinimum ?? -Infinity) || value > (rule.maximum ?? Infinity))) fail('is out of range');
  if (kind === 'array') {
    if (rule.uniqueItems && new Set(value).size !== value.length) fail('contains duplicate entries');
    value.forEach((item, index) => check(item, rule.items, location + '[' + index + ']'));
  }
  if (kind === 'object') {
    for (const key of rule.required ?? []) {
      if (!Object.hasOwn(value, key)) fail('is missing ' + key);
    }
    for (const [key, item] of Object.entries(value)) {
      const child = Object.hasOwn(rule.properties ?? {}, key) ? rule.properties[key] : rule.additionalProperties;
      if (!child) fail('has unknown option ' + key);
      check(item, child, location + '.' + key);
    }
  }
}

export function validateProfileShape(profile) {
  check(profile, schema, 'profile');
}
