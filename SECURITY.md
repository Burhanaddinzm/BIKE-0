# Security Policy

## Reporting a vulnerability

Please **don't open a public issue.** Report it privately through GitHub: **Security → Report a vulnerability** ([private advisory](../../security/advisories/new)).

Include what you found, how to reproduce it, and what an attacker could do. You'll get an acknowledgement within a week.

## Scope notes

* `API_KEYS` empty means authentication is **off**. That is meant for local development only; set keys for any deployment reachable by others.
* Change `POSTGRES_PASSWORD` from the default before exposing a deployment.
* Uploaded photos are checked by content (JPEG/PNG/WebP magic bytes) and size-limited; report any bypass.
