import path from 'node:path';

const indexModule = /^index(?:\.[cm]?[jt]sx?)?$/;
const operationHook = /^use[A-Z].*(?:Query|Mutation)(?:State|Subscription)?$/;

function checkNamespaceUse(context, value, seen) {
  const parent = value.parent;
  if (parent.type === 'AwaitExpression' || parent.type === 'ChainExpression') {
    checkNamespaceUse(context, parent, seen);
  } else if (parent.type === 'MemberExpression' && parent.object === value) {
    const name = parent.computed ? parent.property.value : parent.property.name;
    if (operationHook.test(name)) context.report({ node: parent.property, messageId: 'featureOperation' });
  } else if (parent.type === 'VariableDeclarator' && parent.init === value) {
    if (parent.id.type === 'ObjectPattern') {
      for (const prop of parent.id.properties) {
        if (!prop.computed && operationHook.test(prop.key?.name ?? prop.key?.value)) {
          context.report({ node: prop.key, messageId: 'featureOperation' });
        }
      }
    } else if (parent.parent.kind === 'const') {
      checkNamespaceBinding(context, parent, seen);
    }
  }
}

function checkNamespaceBinding(context, declaration, seen) {
  for (const variable of context.sourceCode.getDeclaredVariables(declaration)) {
    if (seen.has(variable)) continue;
    seen.add(variable);
    for (const reference of variable.references) {
      if (reference.isRead()) checkNamespaceUse(context, reference.identifier, seen);
    }
  }
}

export default {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { composition: { type: 'boolean' } }, additionalProperties: false }],
    messages: {
      upward: 'The {{from}} layer cannot import from the {{to}} layer.',
      internal: 'Use the public entry {{entry}} to access this module.',
      uiBarrel: 'Import a UI primitive directly from its public entry.',
      transport: 'Pages and widgets compose features. Delegate transport to a feature or entity operation.',
      featureOperation: 'Keep the query or mutation in the owning feature or entity. Compose its UI or delegate from a route loader or action.',
      publicExports: 'Explicitly name the exports at the public entry.',
    },
  },
  create(context) {
    const { source, aliases, layers, slicedLayers, compositionLayers, domainLayers, uiDir, apiDir } =
      context.settings.feArchitecture;
    const { entryStem } = context.settings.feArchitecture;
    const entryModule = name => name?.replace(/\.[cm]?[jt]sx?$/, '') === entryStem;
    const sourceParts = filename => path.relative(source, filename).split(path.sep);
    const within = (parts, prefix) => prefix.every((part, index) => parts[index] === part);
    const ui = uiDir.split('/');
    const api = apiDir.split('/');
    function publicEntryDepth(parts) {
      if (within(parts, ui)) return ui.length + 1;
      if (within(parts, api)) return api.length + 1;
      if (slicedLayers.includes(parts[0])) return 2;
      return 0;
    }
    const current = sourceParts(context.filename);
    const currentLayer = layers.indexOf(current[0]);
    const composition = context.options[0]?.composition && compositionLayers.includes(current[0]);
    const entryDepth = publicEntryDepth(current);
    const publicEntry = entryDepth > 0 && current.length === entryDepth + 1 && entryModule(current.at(-1));

    function check(node) {
      if (!node) return;
      const specifier = node.type === 'TemplateLiteral' && node.expressions.length === 0
        ? node.quasis[0].value.cooked
        : node.value;
      if (typeof specifier !== 'string') return;

      const alias = aliases.find(([prefix]) => specifier.startsWith(prefix));
      const local = alias ? specifier.slice(alias[0].length) : specifier;
      const [modulePath] = local.split(/[?#]/, 1);
      let target;
      if (alias) target = path.resolve(alias[1], modulePath);
      else if (modulePath.startsWith('.')) target = path.resolve(path.dirname(context.filename), modulePath);
      else return;

      const parts = sourceParts(target);
      const [layer] = parts;
      const statement = node.parent;
      const typeOnly = statement.type === 'TSImportType' || statement.importKind === 'type' ||
        statement.exportKind === 'type' || (statement.specifiers?.length > 0 &&
          statement.specifiers.every(specifier => specifier.importKind === 'type' || specifier.exportKind === 'type'));
      if (composition && !typeOnly) {
        if (within(parts, api)) {
          context.report({ node, messageId: 'transport' });
          return;
        }
        if (domainLayers.includes(layer)) {
          for (const specifier of statement.specifiers ?? []) {
            if (specifier.importKind === 'type' || specifier.exportKind === 'type') continue;
            if (specifier.type === 'ImportNamespaceSpecifier') checkNamespaceBinding(context, specifier, new Set());
            else if (operationHook.test((specifier.imported ?? specifier.local)?.name)) {
              context.report({ node: specifier, messageId: 'featureOperation' });
            }
          }
          if (statement.type === 'ImportExpression') checkNamespaceUse(context, statement, new Set());
        }
      }
      if (currentLayer >= 0 && layers.indexOf(layer) > currentLayer) {
        context.report({ node, messageId: 'upward', data: { from: current[0], to: layer } });
        return;
      }
      if (within(parts, ui) && (!parts[ui.length] || (indexModule.test(parts[ui.length]) || entryModule(parts[ui.length])))) {
        context.report({ node, messageId: 'uiBarrel' });
        return;
      }

      const depth = publicEntryDepth(parts);
      const inside = parts.slice(depth).join('/');
      if (!depth || !inside || entryModule(inside)) return;
      const entry = parts.slice(0, depth);
      if (!entry.every((part, index) => current[index] === part)) {
        context.report({ node, messageId: 'internal', data: { entry: entry.join('/') } });
      }
    }

    return {
      ImportDeclaration: node => check(node.source),
      ExportNamedDeclaration(node) {
        if (publicEntry && node.specifiers.some(specifier => specifier.exported.name === 'default')) {
          context.report({ node, messageId: 'publicExports' });
        }
        check(node.source);
      },
      ExportDefaultDeclaration(node) {
        if (publicEntry) context.report({ node, messageId: 'publicExports' });
      },
      ExportAllDeclaration(node) {
        if (publicEntry) context.report({ node, messageId: 'publicExports' });
        check(node.source);
      },
      ImportExpression: node => check(node.source),
      TSImportType: node => check(node.source),
      TSExternalModuleReference: node => check(node.expression),
    };
  },
};
