import { existsSync } from 'node:fs';
import { parse, join } from 'node:path';
import { exportedFunctions } from './exported-functions.mjs';

function bindingOf(context, identifier) {
  let scope = context.sourceCode.getScope(identifier);
  while (scope && !scope.set.has(identifier.name)) scope = scope.upper;
  return scope?.set.get(identifier.name);
}

const selectorFactories = new Set(['createSelector', 'createDraftSafeSelector', 'createStructuredSelector']);
const selectorPackages = new Set(['@reduxjs/toolkit', 'reselect']);

function isSelectorFactory(context, expr, seen = new Set()) {
  if (!expr || seen.has(expr)) return false;
  seen.add(expr);
  if (expr.type === 'CallExpression' && expr.callee.type === 'MemberExpression' && expr.callee.property.name === 'withTypes') {
    return isSelectorFactory(context, expr.callee.object, seen);
  }
  if (expr.type === 'MemberExpression' && expr.object.type === 'Identifier') {
    const property = expr.computed ? expr.property.value : expr.property.name;
    return selectorFactories.has(property) && bindingOf(context, expr.object)?.defs.some(def =>
      def.node.type === 'ImportNamespaceSpecifier' && selectorPackages.has(def.parent.source.value));
  }
  if (expr.type !== 'Identifier') return false;
  return bindingOf(context, expr)?.defs.some(def => {
    if (def.node.type === 'ImportSpecifier') {
      return selectorPackages.has(def.parent.source.value) && selectorFactories.has(def.node.imported.name);
    }
    return def.node.type === 'VariableDeclarator' && def.parent.kind === 'const' && isSelectorFactory(context, def.node.init, seen);
  });
}

export const typeExceptions = {
  meta: {
    type: 'problem', schema: [],
    messages: { typeException: 'Scope the type exception to this line and explain the invariant after --.' },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          const directive = /^\s*eslint-disable(-next-line|-line)?\s+([^\n]*?)\s*(?:\s+--\s+(.+))?$/s.exec(comment.value);
          if (!directive || !directive[2].split(/[,\s]+/).includes('no-restricted-syntax')) continue;
          if (!directive[1] || !directive[3]?.trim()) context.report({ loc: comment.loc, messageId: 'typeException' });
        }
      },
    };
  },
};

export const helperSpec = {
  meta: {
    type: 'problem', schema: [],
    messages: { missingSpec: 'Cover the exported behavior in a colocated spec ({{files}}).' },
  },
  create(context) {
    return {
      Program(node) {
        const { dir, name } = parse(context.filename);
        const files = context.settings.feArchitecture.specSuffixes.map(suffix => name + suffix);
        if (files.some(file => existsSync(join(dir, file)))) return;
        if (exportedFunctions(context, node, isSelectorFactory).size) context.report({ node, messageId: 'missingSpec', data: { files: files.join(' or ') } });
      },
    };
  },
};

function isEndpointBuilder(context, callee) {
  if (callee.type !== 'MemberExpression' || callee.object.type !== 'Identifier') return false;
  const isEndpoints = node => node.parent.type === 'Property' && node.parent.value === node &&
    (node.parent.key.name ?? node.parent.key.value) === 'endpoints';
  return bindingOf(context, callee.object)?.defs.some(def => {
    if (def.type !== 'Parameter' || def.node.params[0] !== def.name) return false;
    if (isEndpoints(def.node)) return true;
    const declaration = def.node.parent.type === 'VariableDeclarator' ? def.node.parent : def.node;
    return context.sourceCode.getDeclaredVariables(declaration).some(variable =>
      variable.defs.some(candidate => candidate.type === 'FunctionName' || candidate.type === 'Variable') &&
      variable.references.some(ref => isEndpoints(ref.identifier)));
  });
}

export const apiContracts = {
  meta: {
    type: 'problem', schema: [],
    messages: {
      returnType: 'Declare the response type on this exported API operation or its function signature.',
      requestType: 'Declare the input type on this API parameter or its function signature.',
      endpointTypes: 'Supply the response and request types for this RTK Query endpoint, plus the page parameter for infinite queries.',
    },
  },
  create(context) {
    return {
      Program(node) {
        for (const [fn, binding] of exportedFunctions(context, node)) {
          if (binding?.typeAnnotation) continue;
          if (!fn.returnType) context.report({ node: fn, messageId: 'returnType' });
          for (const param of fn.params) {
            const input = param.type === 'AssignmentPattern' ? param.left : param;
            if (!input.typeAnnotation) context.report({ node: input, messageId: 'requestType' });
          }
        }
      },
      CallExpression(node) {
        if (!context.settings.feArchitecture.rtkQuery) return;
        const method = node.callee.property?.name;
        if (!['query', 'mutation', 'infiniteQuery'].includes(method) || !isEndpointBuilder(context, node.callee)) return;
        const expected = method === 'infiniteQuery' ? 3 : 2;
        if ((node.typeArguments?.params.length ?? 0) < expected) context.report({ node, messageId: 'endpointTypes' });
      },
    };
  },
};
