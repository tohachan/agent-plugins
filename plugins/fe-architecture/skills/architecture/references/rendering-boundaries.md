# Boundaries that depend on the renderer

Start with an actual route and a caller that renders it. Identify what runs during build, per request, and in the browser. A profile's SSR switch enables document checks. Additional guarantees depend on the framework mode, compiler and host.

| Capability | Acceptance case for the consuming application |
| --- | --- |
| File-based routing | Read the framework's generated manifest or supported route discovery API; include layouts, index, dynamic paths, errors and a representative concrete URL. Prove that removing an expected route fails coverage. |
| Server-only modules | Build a server loader which imports a server-only module and exposes a public value. The browser bundle excludes its implementation. Then import the same module from a rendered client component and require a boundary diagnostic. |
| React Server Components and actions | Exercise the actual RSC compiler and transport. Use values supported by that framework and version at the client boundary. Test rejected values and verify the server action independently enforces permissions and validates input. |
| Islands | Identify each interactive island's browser entry, hydration trigger and permitted props. Check that the static shell works first, and that the island activates and cleans up in the intended circumstances. |
| Streaming UI | Observe an initial fallback before the deferred content resolves, then the final accessible content. Exercise a rejected stream and navigation or disconnect during loading. A successful final document alone cannot establish progressive delivery. |

## Verified server-module case

A React Router 8.5.3 framework-mode production build accepted a route loader importing a harmless label from a colocated module named `label.server.ts`. Its default component rendered the loader data. The unique label stayed out of the generated client bundle. Moving the same import into the client render caused the production compiler to reject the server-only module. Reproduce by changing the render from reading loader data to calling the imported function directly, then repeat the same production build.

This case covers framework-mode server modules. The file-routing, RSC, action, island and streaming cases above are adoption checks for their respective runtimes; the generic adapter does not certify them. [React Router server modules](https://reactrouter.com/api/framework-conventions/server-modules) · [React client boundary](https://react.dev/reference/rsc/use-client) · [Astro islands](https://docs.astro.build/en/concepts/islands/)
