import path from 'node:path';

const functions = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const typeWrappers = new Set(['TSAsExpression', 'TSTypeAssertion', 'TSSatisfiesExpression', 'TSNonNullExpression']);

function unwrap(node) {
  while (node && typeWrappers.has(node.type)) node = node.expression;
  return node;
}

function definitionOf(identifier, sourceCode) {
  if (identifier?.type !== 'Identifier') return;
  let scope = sourceCode.getScope(identifier);
  while (scope && !scope.set.has(identifier.name)) scope = scope.upper;
  return scope?.set.get(identifier.name)?.defs[0];
}

function importedReactName(node, sourceCode) {
  const member = node?.type === 'MemberExpression' || node?.type === 'TSQualifiedName';
  const identifier = member ? node.object ?? node.left : node;
  const binding = definitionOf(identifier, sourceCode);
  if (binding?.type !== 'ImportBinding' || binding.parent.source.value !== 'react') return;
  if (!member) return binding.node.imported?.name;
  if (binding.node.type === 'ImportSpecifier' && binding.node.imported.name !== 'default') return;
  return node.computed ? node.property.value : (node.property ?? node.right).name;
}

export default {
  meta: {
    type: 'problem', schema: [],
    messages: {
      components: 'Keep one top-level component per file. Found {{names}}. Split independent components or declare the exact parts of a compound module.',
      lines: 'Component module has {{actual}} physical lines (limit {{limit}}). Split responsibilities that change independently.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const { projectRoot, componentFiles: policy } = context.settings.feArchitecture;
    return {
      Program(program) {
        const reactName = node => importedReactName(node, sourceCode);
        function renders(value, seen = new Set()) {
          const node = unwrap(value);
          if (!node) return false;
          switch (node.type) {
            case 'JSXElement':
            case 'JSXFragment':
              return true;
            case 'Literal':
              return node.value === null || typeof node.value === 'string' || typeof node.value === 'number';
            case 'TemplateLiteral':
              return true;
            case 'CallExpression': {
              if (reactName(node.callee) === 'createElement') return true;
              const callback = unwrap(node.arguments[0]);
              return node.callee.type === 'MemberExpression' && ['map', 'flatMap'].includes(node.callee.property.name) &&
                callback && functions.has(callback.type) && functionRenders(callback, seen);
            }
            case 'ConditionalExpression':
              return renders(node.consequent, seen) || renders(node.alternate, seen);
            case 'LogicalExpression':
              return renders(node.right, seen) || renders(node.left, seen);
            case 'ArrayExpression':
              return node.elements.some(element => renders(element, seen));
            case 'AwaitExpression':
              return renders(node.argument, seen);
            case 'Identifier': {
              if (node.name === 'children') return true;
              const def = definitionOf(node, sourceCode);
              if (def?.parent?.kind !== 'const' || !def.node.init || seen.has(def.node)) return false;
              return renders(def.node.init, new Set(seen).add(def.node));
            }
            case 'MemberExpression':
              return node.property.name === 'children';
            default:
              return false;
          }
        }
        function hasReturn(node, seen) {
          if (!node || functions.has(node.type) || node.type.startsWith('Class')) return false;
          if (node.type === 'ReturnStatement') return renders(node.argument, seen);
          // Only follow statements owned by the function. Nested functions can render unrelated JSX.
          return (sourceCode.visitorKeys[node.type] ?? []).some(key => {
            const child = node[key];
            return Array.isArray(child) ? child.some(item => hasReturn(item, seen)) : hasReturn(child, seen);
          });
        }
        function functionRenders(fn, seen) {
          return fn.body?.type === 'BlockStatement' ? hasReturn(fn.body, seen) : renders(fn.body, seen);
        }
        function isComponent(value, annotation) {
          const node = unwrap(value);
          if (!node) return false;
          if (['FC', 'FunctionComponent', 'ComponentType'].includes(reactName(annotation?.typeAnnotation?.typeName))) return true;
          if (functions.has(node.type)) {
            const result = reactName(node.returnType?.typeAnnotation?.typeName);
            return ['ReactNode', 'ReactElement'].includes(result) || functionRenders(node, new Set());
          }
          if (node.type === 'CallExpression') {
            if (['memo', 'forwardRef', 'lazy'].includes(reactName(node.callee))) return true;
            const wrapped = unwrap(node.arguments[0]);
            return /^with[A-Z]/.test(node.callee.name ?? '') && wrapped &&
              (wrapped.type === 'Identifier' ? /^[A-Z]/.test(wrapped.name) : isComponent(wrapped));
          }
          return ['ClassExpression', 'ClassDeclaration'].includes(node.type) &&
            ['Component', 'PureComponent'].includes(reactName(node.superClass));
        }

        const names = [];
        function record(name, value, annotation, isDefault = false) {
          if ((isDefault || /^[A-Z]/.test(name)) && isComponent(value, annotation)) names.push(name);
        }
        for (const statement of program.body) {
          const isDefault = statement.type === 'ExportDefaultDeclaration';
          const node = isDefault || statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
          if (!node) continue;
          if (node.type === 'VariableDeclaration') {
            for (const variable of node.declarations) {
              if (variable.id.type === 'Identifier') record(variable.id.name, variable.init, variable.id.typeAnnotation);
            }
          } else {
            record(node.id?.name ?? (isDefault ? 'default' : ''), node, undefined, isDefault);
          }
        }
        if (!names.length) return;
        const file = path.relative(projectRoot, context.filename).split(path.sep).join('/');
        const exception = policy.exceptions?.[file];
        if (names.length > 1 && !names.every(name => exception?.components?.includes(name))) {
          context.report({ node: program, messageId: 'components', data: { names: names.join(', ') } });
        }
        const lines = sourceCode.lines.length - Number(sourceCode.lines.at(-1) === '');
        const limit = exception?.maxLines ?? policy.maxLines;
        if (lines > limit) context.report({ node: program, messageId: 'lines', data: { actual: lines, limit } });
      },
    };
  },
};
