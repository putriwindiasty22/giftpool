# Giftpool

Giftpool is a small group gifting app built for the Netlify Unwrapped hackathon, on the theme of Gifting. Anyone can create a shared gift fund for a person and an occasion, then share a single link. Friends open the link and pledge money toward the goal. A progress bar fills up as pledges come in. When the pledges reach the goal, the pool flips to a funded celebration state and no further pledges are accepted.

## How it works

- The landing page has one form: who the gift is for, what the gift is, the goal amount in dollars, and the organizer name.
- Creating a pool returns a shareable link with the pool id in the query string, like `?p=abc123xyz0`. Anyone with the link sees the same live pool.
- Visitors pledge a name, an amount, and an optional short note. The server enforces the rules: no pledge can exceed the amount still remaining, and a funded pool rejects new pledges.
- The pool page refreshes itself every 15 seconds, so new pledges from friends appear without a manual reload.

## Netlify architecture

### Netlify Server

All API logic runs in a single long lived Netlify Server defined in `netlify/server/index.mjs`. It is not a set of short lived functions: the server stays running and handles every request for the app.

- The module exports `config = { path: "/api/*" }`, so every `/api` request is routed to this server.
- The default export is a fetch style handler, `(req, context) => Response`, built by the exported `createHandler(store)` factory. Tests can inject a fake store through that factory, while production passes `null` and the real Netlify Blobs store is created lazily on first use.
- Routes:
  - `POST /api/pools` creates a pool and returns it with status 201.
  - `GET /api/pools/{id}` returns one pool, or 404 when it does not exist.
  - `POST /api/pools/{id}/pledges` adds a pledge and returns the updated pool.
  - Any other `/api` path returns a 404 JSON error.
- All rule enforcement happens here on the server: input validation and sanitizing, goal limits, the remaining amount check, and the funded lock. Totals are always recomputed from the stored pledges array, never trusted from the client.

### Netlify Blobs

Pool state lives in Netlify Blobs, in a store named `giftpool` with strong consistency. Each pool is one JSON object stored under the key `pool:` plus its id, shaped as `{ id, recipient, gift, goal, organizer, pledges, createdAt }`. Because state is server side and shared, every visitor who opens the link sees the same pool, the same pledges, and the same progress.

### Frontend

The frontend is a single page app in `public/` with plain HTML, CSS, and JavaScript. There is no build step, no framework, and no external assets, so Netlify simply publishes the `public` folder as static files (see `netlify.toml`).

## Run it locally

You need Node.js 24 and the Netlify CLI.

```sh
npm install
npx netlify dev
```

Then open the local URL the CLI prints. The dev server serves the static frontend and routes `/api` calls to the Netlify Server, with a local Blobs store, so the full flow works offline on your machine.

## Test the API without a browser

```sh
node test-local.mjs
```

This imports `createHandler` from the server module, injects an in memory fake Blobs store, and exercises the main flows: creating a pool, reading it back, pledging, rejecting an over goal pledge, funding the pool, rejecting pledges after funding, 404 handling, and invalid input handling. It prints PASS or FAIL per case and exits non zero on any failure.

## Tech notes

- Pool ids are 10 characters drawn from a cryptographic random source over the alphabet a to z and 0 to 9.
- Amounts are whole dollars. Goals are 1 to 10000 dollars, pledges are 1 to 100000 dollars but can never exceed the remaining amount.
- Strings are trimmed and stripped of control characters on the server before they are stored.
- There are no accounts and no payments. A pledge is a promise recorded in the pool, which keeps the app simple and safe for a hackathon demo.
