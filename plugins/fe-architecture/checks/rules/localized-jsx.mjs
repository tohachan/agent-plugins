const textAttributes = new Set([
  'alt', 'aria-description', 'aria-label', 'aria-placeholder', 'aria-roledescription', 'aria-valuetext',
  'label', 'placeholder', 'title',
]);

export default {
  meta: {
    type: 'problem', schema: [],
    messages: { literal: 'Read user-visible text and accessible names from the configured locale resources.' },
  },
  create(context) {
    function check(node) {
      if (!node) return;
      if (node.type === 'ConditionalExpression') {
        check(node.consequent);
        check(node.alternate);
        return;
      }
      const values = node.type === 'TemplateLiteral' ? node.quasis.map(part => part.value.cooked) : [node.value];
      if (values.some(value => typeof value === 'string' && /\p{L}/u.test(value))) {
        context.report({ node, messageId: 'literal' });
      }
    }
    return {
      JSXText: check,
      JSXExpressionContainer(node) {
        if (node.parent.type === 'JSXElement' || node.parent.type === 'JSXFragment') check(node.expression);
      },
      JSXAttribute(node) {
        const parent = node.parent;
        const description = node.name.name === 'content' && parent.name.name === 'meta' &&
          parent.attributes.some(attr => attr.name?.name === 'name' && attr.value?.value === 'description');
        if (description || textAttributes.has(node.name.name)) check(node.value?.expression ?? node.value);
      },
    };
  },
};
