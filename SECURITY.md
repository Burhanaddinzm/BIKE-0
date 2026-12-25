# Security Policy

## Reporting a vulnerability

Please **don't open a public issue.** Report it privately through GitHub: **Security → Report a vulnerability** ([private advisory](../../security/advisories/new)).

Include what you found, how to reproduce it, and what an attacker could do. You'll get an acknowledgement within a week.

## Scope notes

* `API_KEYS` empty means authentication is **off**. That is meant for local development only; set keys for any deployment reachable by others.
* **Photos are public by link.** With keys set, everything under `/v1` asks for one except `GET /v1/photos/<id>`: browsers and marketplaces load images without a key. The id is random, but whoever has a link can open it. A way to list or guess photo ids without a key is a vulnerability; please report it.
* The pages under `/app`, the API reference under `/docs` and `/health` also open without a key. They hold no shop data.
* Change `POSTGRES_PASSWORD` from the default before exposing a deployment.
* The AI and price-search keys stay on the server. If you find one in a response, an error message or a log, report it.
* Uploaded photos are checked by content (JPEG/PNG/WebP magic bytes) and size-limited; report any bypass.
