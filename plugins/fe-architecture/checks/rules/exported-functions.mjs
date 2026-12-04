// Follow local exports so a separate export list has the same contract as an inline export.
export function exportedFunctions(context, program, isFunctionFactory) {
  const moduleScope = context.sourceCode.getScope(program).childScopes.find(scope => scope.type === 'module');
  const functions = new Map();
  const seen = new Set();

  function collect(node, binding) {
    if (!node || seen.has(node)) return;
    seen.add(node);
    switch (node.type) {
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        functions.set(node, binding);
        break;
      case 'CallExpression':
        if (isFunctionFactory?.(context, node.callee)) functions.set(node, binding);
        break;
      case 'Identifier':
        for (const def of moduleScope?.set.get(node.name)?.defs ?? []) collect(def.node);
        break;
      case 'VariableDeclaration':
        node.declarations.forEach(declaration => collect(declaration));
        break;
      case 'VariableDeclarator':
        collect(node.init, node.id);
        break;
    }
  }

  for (const statement of program.body) {
    if (statement.type === 'ExportDefaultDeclaration') collect(statement.declaration);
    if (statement.type !== 'ExportNamedDeclaration' || statement.source || statement.exportKind === 'type') continue;
    collect(statement.declaration);
    for (const specifier of statement.specifiers) {
      if (specifier.exportKind !== 'type') collect(specifier.local);
    }
  }
  return functions;
}
