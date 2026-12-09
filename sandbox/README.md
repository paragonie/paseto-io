# Token sandbox

The JavaScript behind [paseto.io/demo](https://paseto.io/demo). Everything runs
in the browser: tokens and keys are never sent anywhere.

| File | What it does |
| --- | --- |
| `src/paseto.js` | v3, v4, v5 and v6 tokens, using the [noble](https://paulmillr.com/noble/) cryptography libraries |
| `src/keys.js` | reads and writes keys, as PASERK or hex |
| `src/json.js` | formats JSON without changing its values, and finds duplicate keys |
| `src/read.js`, `src/create.js` | read and create tokens for the page, with messages about any problems |
| `src/app.js` | the page itself |

It's written for this page, not as a general-purpose library.

## Building

The page needs `public/sandbox/sandbox.js`, which isn't in Git. This installs the
pinned libraries and builds it:

```sh
cd sandbox
npm run build
```

Or with Docker (`docker compose up` also does this before it starts the site):

```sh
docker compose run --rm sandbox
```

Run it again after changing anything in `src`. The web server doesn't need Node.js:
you can build the file anywhere and copy it over. It isn't minified, so people can
read what runs on the page.

## Reviewing

Start with `src/paseto.js`, which follows the spec's numbered steps and uses its
variable names.

`npm run verify`, or `docker compose run --rm sandbox npm run verify`, checks the rest:

- The libraries match `package-lock.json` and have valid npm signatures.
- The tests pass, including [the official test vectors](https://github.com/paseto-standard/test-vectors), which are
  downloaded from a fixed commit.
- The script builds.
