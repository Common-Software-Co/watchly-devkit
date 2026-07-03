# Watchly Devkit — agent / contributor notes

## TL;DR

- **Watchly Devkit** is a Next.js **App Router** app meant to run **inside a parent `<iframe>`** on a Watchly device (legacy on-device parent at `http://ui`, or the cloud **App Shell** at `https://watchly.ai`).
- Live TV context arrives via **`postMessage`**, not by rewriting `iframe.src`. Envelope: **`{ type: "watchly:context", payload: WatchlyContext }`** (Zod-validated).
- On mount when embedded, **`WatchlyProvider`** posts **`{ type: "watchly:ready" }`** to the parent so it can re-send the latest context (postMessage does not queue).
- UI reads **`useWatchlyContext()`** from **`WatchlyProvider`** ([`lib/watchly-provider.tsx`](lib/watchly-provider.tsx)); schema lives in [`lib/watchly-schema.ts`](lib/watchly-schema.ts).
- **Custom Props** arrive as iframe URL query params; read them with **`useWatchlyProps()`** ([`lib/use-watchly-props.tsx`](lib/use-watchly-props.tsx)). Props are public configuration — never secrets.
- **Security:** allowlist **`event.origin`** with **`NEXT_PUBLIC_ALLOWED_PARENT_ORIGINS`** (include **`https://watchly.ai`** for the cloud App Shell, **`http://ui`** for legacy, and local-dev origins); when embedded, require **`event.source === window.parent`**. Gate parsing on **`event.data?.type === "watchly:context"`** before Zod.
- **Dev:** **`/dev-kiosk`** simulates the parent (development only). Adding **`app/<segment>/page.tsx`** requires regenerating [`lib/dev-kiosk-routes.generated.ts`](lib/dev-kiosk-routes.generated.ts) via **`npm run generate:dev-kiosk-routes`** (also **`predev`** / **`prebuild`**).
- **Monorepo:** the canonical app is repo root; **`packages/create-watchly-app/template/`** is the scaffold — sync with **`node scripts/sync-create-watchly-template.mjs`** from repo root after substantive changes.

## What this project is

**Watchly Devkit** (`watchly-devkit/`) is a **standalone** Next.js (App Router) app that runs **inside an `<iframe>`** on a Watchly device. It receives messages from the Watchly host page and exposes a React context describing what’s on the monitored TV.

## How it is loaded and how it gets “host” state

The **parent** (host) sets the iframe **`src`** to this app’s URL. The iframe document is **this Next.js app**; parent and child are often **cross-origin** in production.

**Updates:** the parent calls **`iframe.contentWindow.postMessage(message, targetOrigin)`**. **`targetOrigin`** must be this app’s **serialized origin** (e.g. `https://watchly.example.com`), matching the iframe URL — not `*` in production. Do **not** drive high-frequency context by repeatedly changing **`iframe.src`** (full navigations); use **`postMessage`**.

The child listens on **`window`** for **`message`** events. Only messages that pass **origin allowlisting** and **schema validation** update UI state.

## Envelope and payload

- Expected shape: **`{ type: "watchly:context", payload: WatchlyContext }`**.
- **`WatchlyContext`** is defined in [`lib/watchly-schema.ts`](lib/watchly-schema.ts) and validated with **Zod** (`watchlyContextMessageSchema` in [`lib/watchly-post-message.ts`](lib/watchly-post-message.ts)).
- The React tree reads the latest validated payload from **`WatchlyProvider`** / **`useWatchlyContext()`** ([`lib/watchly-provider.tsx`](lib/watchly-provider.tsx)).

## `WatchlyContext.frame` semantics (for UI logic)

- **`imageRoute`** is the coarse visual classification (e.g. **`football`**, **`baseball`**, **`commercial`**, **`unknown`**). Prefer it when the question is “what kind of frame did Watchly classify?”
- **`currentSport`** is the **named sport** when the TV is showing sport content; it may be **`null`** when not applicable or unknown.
- **`isCommercial`** is true during ad breaks; **`imageRoute`** may be **`commercial`** while **`currentSport`** still reflects what you might return to — **decide explicitly** whether your UI should hide, dim, or **hold the last** spotlight during commercials.

## Security (non-negotiable)

- **`NEXT_PUBLIC_ALLOWED_PARENT_ORIGINS`**: comma-separated list of **parent** origins that may send messages. Compare **`event.origin`** to this allowlist **exactly** (serialized origins have **no** path; use **`http://ui`**, not **`http://ui/`**). If unset or empty, parsing defaults to **`http://ui`** (legacy on-device parent). Production partner builds that run inside the cloud App Shell **must** include **`https://watchly.ai`**. Local Sail / device-shell testing uses **`http://localhost`**. See [`.env.example`](.env.example).
- When embedded (`window.parent !== window`), require **`event.source === window.parent`** so only the direct parent can drive context.
- **Do not** `console.warn` or run Zod on every `message` event: unrelated same-origin traffic (e.g. dev HMR) exists. **Gate on `event.data?.type === "watchly:context"`** before parsing; see [`lib/watchly-provider.tsx`](lib/watchly-provider.tsx).

## Dev-only tooling

- **`/dev-kiosk`**: simulates the **parent** window (iframe + controls + `postMessage`). Only when **`NODE_ENV === "development"`** (otherwise **`notFound()`**).
- When the kiosk loads a route in its iframe, it adds the query **`i=frame`** (see **`DEV_KIOSK_IFRAME_QUERY_*`** in [`components/dev-kiosk.tsx`](components/dev-kiosk.tsx)). Routes can read **`useSearchParams()`** to adjust copy or layout when **`i=frame`** is present.
- Dev Kiosk can inject **Custom Props** into the iframe URL (right panel); partners read them with **`useWatchlyProps()`**. See **`/dev-props`** for a reference page.
- **Route sidebar:** generated by **`npm run generate:dev-kiosk-routes`** → [`lib/dev-kiosk-routes.generated.ts`](lib/dev-kiosk-routes.generated.ts). **`predev`** / **`prebuild`** run it; the dev watcher can re-run when routes change. **`/dev-kiosk`** itself is **excluded** from the generated list.

### Checklist: add a new app route

1. Add **`app/<segment>/page.tsx`** (and optional **`layout.tsx`**).
2. Ensure **`npm run generate:dev-kiosk-routes`** has run so **`DEV_KIOSK_APP_ROUTES`** includes **`/<segment>`** (this runs via file watcher when `npm run dev` is running).
3. Manually open **`/dev-kiosk`**, pick the route in the nav, and send **`watchly:context`** messages to verify behavior.

## Monorepo: canonical app vs create-watchly-app template

- **Canonical app:** repository root (`watchly-devkit/`).
- **Scaffold template:** **`packages/create-watchly-app/template/`** (copied by **`create-watchly-app`**). Keep it aligned when you change core app behavior, **`lib/`**, **`components/`**, or **`AGENTS.md`**.
- From repo root: **`node scripts/sync-create-watchly-template.mjs`** refreshes the template from the root app (see script header for scope). **`AGENTS.md`** in the template should match this file after a sync.
- So workflow is: first update the canonical app so changes can be visualized and tested, then run `npm run sync:create-template` to update the template.

## Implementation constraints

- **No imports** from `../frontend`, `../backend`, or other monorepo packages outside this app/template.
- Prefer extending **`WatchlyProvider`**, **`watchly-schema`**, and the postMessage envelope rather than ad hoc globals.
- Keep **`README.md`** and **`.env.example`** aligned when changing env vars or the host contract.
- **Next.js:** this repo pins a **specific Next.js major/minor** — APIs and defaults may differ from older training cutoffs. Before unfamiliar changes, skim the version-specific guides under **`node_modules/next/dist/docs/`** and heed deprecation notices.

### Build / App Router pitfalls

- Hooks such as **`useSearchParams()`** can require a **`<Suspense>`** boundary (or equivalent) for static generation / **`next build`** on pages that use them. If **`next build`** fails with missing Suspense, wrap the client subtree or adjust the server/client split.

<!-- BEGIN:nextjs-agent-rules -->

**Next.js note:** treat **`node_modules/next/dist/docs/`** as the source of truth for this installed version; don’t assume older App Router behavior.

<!-- END:nextjs-agent-rules -->
