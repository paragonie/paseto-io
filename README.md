# Paseto.io Website

This repository contains the source code for the website, [paseto.io](https://paseto.io).

If you're looking for the PASETO specification, see [paseto-standard/paseto-spec](https://github.com/paseto-standard/paseto-spec)
instead.

If you're looking for the RFC draft, see [paseto-standard/paseto-rfc](https://github.com/paseto-standard/paseto-rfc)
instead.

## Running It Locally

Install the PHP packages with Composer, then:

```sh
docker compose up
```

This builds the [token sandbox](sandbox/README.md) and runs the site at [localhost:8080](http://localhost:8080). After
changing anything in `sandbox/src`, run `docker compose run --rm sandbox` to build it again.

## Deploying

Build the token sandbox first:

```sh
cd sandbox && npm run build
```

This creates `public/sandbox/sandbox.js`. The server doesn't need Node.js, so you can build it anywhere and copy it over.
