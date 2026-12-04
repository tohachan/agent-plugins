# Reviewing user-supplied content and links

| Boundary | Implementation decision | Acceptance evidence |
| --- | --- | --- |
| Content rendered as text | Bind an ordinary text value through framework interpolation or a text node. Trace where the original value comes from. | A harmless markup-shaped label is displayed verbatim, with no element created from the label. |
| Product feature that accepts rich HTML | Give the conversion and reviewed sanitizer policy one owner. Review allowed markup, URL policy, trust provenance and every caller of a raw-HTML sink such as React's dangerouslySetInnerHTML. | A fixture exercises permitted formatting and rejected elements or attributes. Review the sanitizer and its version separately when introducing it. |
| Links | Resolve destinations through the project's permitted URL policy. For new browsing contexts, keep opener isolation and choose referrer behavior appropriate to the product. Modern anchor target=_blank implies noopener; make it explicit if required by the supported hosts. | Check the rendered destination, intended context and opener behavior. Browser defaults differ for programmatic windows. |
| Page delivery | The deployment owner supplies a CSP compatible with the app's assets and required scripts. A dev server and a production reverse proxy may apply different headers. | Check the actual production response header on representative documents, and exercise required resources under that policy. |

The [local browser example](../testing/references/form-validation.test.mjs) uses plain text, a harmless formatted label, an isolated link and a restrictive fixture-specific response policy. A rendered snapshot alone cannot validate a sanitizer or the production host.

Sources: [React DOM common props](https://react.dev/reference/react-dom/components/common), [link opener behavior](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel/noopener), [CSP deployment](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP).
