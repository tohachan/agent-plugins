const dynamicValue = Symbol('dynamic JSX expression');

function attributeValue(node, name) {
  const attr = node.attributes.find(attribute => attribute.type === 'JSXAttribute' && attribute.name.name === name);
  if (!attr) return undefined;
  if (attr.value === null) return true;
  if (attr.value.type === 'Literal') return attr.value.value;
  const expr = attr.value.expression;
  return expr?.type === 'Literal' ? expr.value : dynamicValue;
}

export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: { usePrimitive: 'Use the catalog component {{component}} for this control.' },
  },
  create(context) {
    const { elements, inputs, inputFallback, select } = context.settings.feArchitecture.controls;
    return {
      JSXOpeningElement(node) {
        const tag = node.name.name;
        let component = Object.hasOwn(elements, tag) ? elements[tag] : null;
        if (tag === 'input') {
          const type = String(attributeValue(node, 'type') ?? 'text').toLowerCase();
          if (type === 'hidden') return;
          component = Object.hasOwn(inputs, type) ? inputs[type] : inputFallback;
        }
        if (tag === 'select') {
          const multiple = attributeValue(node, 'multiple');
          const size = attributeValue(node, 'size');
          if (multiple && !select.multiple) return;
          if ((size === dynamicValue || Number(size) > 1) && !select.listbox) return;
        }
        if (component) context.report({ node, messageId: 'usePrimitive', data: { component } });
      },
    };
  },
};
