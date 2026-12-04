const colorProperty = /(?:color$|^(?:background|fill|stroke)$)/i;
const themeDimension = /^(?:margin|padding|(?:row|column)?gap|(?:min|max)?(?:width|height)|fontSize|lineHeight|border.*Radius|zIndex)/i;
const colorLiteral = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const fixedLength = /(?:^|\s|\()-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|pt)\b/i;
const cssKeywords = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer', 'currentcolor', 'transparent', 'none']);
const classComposers = new Set(['cn', 'clsx', 'classnames', 'classNames', 'twMerge']);
const arbitraryToken = /(?:^|:)(?:(?:bg|text|border|ring|fill|stroke)-\[(?:#[\da-f]{3,8}|(?:rgba?|hsla?|oklch)\([^\]]*\))\]|(?:-?[pm][trblxyse]?|gap(?:-[xy])?|space-[xy]|rounded(?:-[trblse]+)?)-\[-?[\d.]+(?:px|rem|em)\])/i;

export default {
  meta: {
    type: 'problem', schema: [{ type: 'object', properties: { checkClasses: { type: 'boolean' } }, additionalProperties: false }],
    messages: {
      themeValue: 'Use a theme token or semantic utility for the fixed {{property}} value.',
      arbitraryClass: 'Use a semantic color or spacing token instead of the arbitrary utility {{utility}}.',
    },
  },
  create(context) {
    function checkText(node, text) {
      if (typeof text !== 'string') return;
      const utility = text.split(/\s+/).find(value => arbitraryToken.test(value));
      if (utility) context.report({ node, messageId: 'arbitraryClass', data: { utility } });
    }

    function checkClassValue(node, inComposer = false) {
      if (!node) return;
      switch (node.type) {
        case 'Literal':
          checkText(node, node.value);
          break;
        case 'JSXExpressionContainer':
        case 'TSAsExpression':
        case 'TSSatisfiesExpression':
        case 'TSNonNullExpression':
          checkClassValue(node.expression, inComposer);
          break;
        case 'TemplateLiteral': {
          // Only inspect whole utilities. Adjacent substitutions can change a prefix or suffix.
          const chunks = node.quasis.map(piece => piece.value.cooked ?? '');
          chunks.forEach((chunk, index) => {
            let whole = chunk;
            if (index > 0) whole = whole.replace(/^\S+/, '');
            if (index < node.expressions.length) whole = whole.replace(/\S+$/, '');
            checkText(node.quasis[index], whole);
          });
          node.expressions.forEach((expression, index) => {
            if ((index === 0 && !chunks[index] || /\s$/.test(chunks[index])) &&
                (index === chunks.length - 2 && !chunks[index + 1] || /^\s/.test(chunks[index + 1]))) {
              checkClassValue(expression);
            }
          });
          break;
        }
        case 'ConditionalExpression':
          checkClassValue(node.consequent, inComposer);
          checkClassValue(node.alternate, inComposer);
          break;
        case 'LogicalExpression':
          if (node.operator !== '&&') checkClassValue(node.left, inComposer);
          checkClassValue(node.right, inComposer);
          break;
        case 'CallExpression':
          if (classComposers.has(node.callee.name)) {
            for (const arg of node.arguments) checkClassValue(arg, true);
          }
          break;
        case 'ArrayExpression':
          if (inComposer) for (const item of node.elements) checkClassValue(item, true);
          break;
        case 'ObjectExpression':
          if (inComposer) for (const property of node.properties) {
            if (property.type === 'Property') checkClassValue(property.key);
          }
          break;
      }
    }
    function checkValue(node, property) {
      if (node.type === 'ConditionalExpression') {
        checkValue(node.consequent, property);
        checkValue(node.alternate, property);
        return;
      }
      const value = node.type === 'TemplateLiteral' && node.expressions.length === 0
        ? node.quasis[0].value.cooked : node.value;
      const color = colorProperty.test(property) && typeof value === 'string' &&
        (colorLiteral.test(value) || (/^[a-z]+$/i.test(value) && !cssKeywords.has(value.toLowerCase())));
      const dimension = themeDimension.test(property) &&
        ((typeof value === 'number' && value !== 0) || (typeof value === 'string' && fixedLength.test(value)));
      if (color || dimension) context.report({ node, messageId: 'themeValue', data: { property } });
    }

    return {
      'JSXAttribute[name.name="className"]'(node) {
        if (context.options[0]?.checkClasses) checkClassValue(node.value);
      },
      'JSXAttribute[name.name="style"] Property'(node) {
        // Only inspect a style object's own properties; nested callbacks may contain unrelated objects.
        let styles = node.parent.parent;
        while (['TSAsExpression', 'TSSatisfiesExpression', 'ConditionalExpression'].includes(styles.type)) styles = styles.parent;
        if (styles.type !== 'JSXExpressionContainer' || styles.parent.name?.name !== 'style' || node.computed) return;
        const property = node.key.name ?? node.key.value;
        checkValue(node.value, property);
      },
    };
  },
};
