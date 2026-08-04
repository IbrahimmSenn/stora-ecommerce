# How this project was built

This codebase was written with heavy AI assistance, across many sessions, by one
developer. That is worth documenting honestly, because the interesting part is
not that AI wrote code — it is what had to be built *around* the AI to make the
output trustworthy, and where it still failed.

## The spec is the context

The single most useful artefact was not a prompt. It was a checked-in project
contract that every session started from, holding:

- **Architecture rules as hard constraints** — handler → service → repository,
  no layer skipping, no ORM, raw SQL through pgx, interfaces for every
  dependency. Stated once, enforced every session.
- **Explicit prohibitions** — the things a model reliably does unless told not
  to: inventing placeholder implementations without flagging them, adding
  dependencies unprompted, writing comments that narrate what the code already
  says, silently restructuring code it was not asked to touch.
- **Scope boundaries** — what belonged to which phase of the project, so
  finished work was not "improved" while something else was being added.

The value is drift resistance. A model has no memory of the decision it made
three sessions ago about where transaction boundaries live; a file it re-reads
every session does. When the layering held across ~40 packages, that was the
spec doing the work, not the model remembering.

The corollary: **the spec is now load-bearing, and a wrong line in it propagates
everywhere.** It needs the same review discipline as code.

## Design direction kept separate from technical spec

UI direction lived in its own brief, apart from the architecture rules. That
separation earned itself when the visual direction changed completely — from an
editorial, magazine-style concept to the current marketplace layout. Because the
brief was isolated, the pivot touched design tokens and components without
reopening any decision about services, transactions, or schema.

Mixing the two into one document would have made that a much riskier change.

## Verification is the part that matters

Generated code is cheap; knowing whether it works is not. Most of the
engineering effort here went into the checks, not the features. The pipeline in
[cicd.md](cicd.md) runs five stages on every push:

1. **Build and test** — Go and frontend suites, then the Go suite re-run inside
   the Docker image that actually ships.
2. **Security scan** — gosec (SAST), govulncheck and `npm audit` (dependencies),
   gitleaks over full git history, trivy on the built image.
3. **Migration validation** — every migration up from an empty database, the
   newest one down and up again, then an idempotent seed.
4. **Ephemeral environment** — deploy the real compose stack, smoke-test the
   critical user flows against it, publish the image as a rollback target.
5. **Deploy** — same scripts, real server.

This is the same shape a production AI feature needs: automated gates that run
without being asked, that fail closed, and that a confident-sounding wrong
answer cannot talk its way past. The gates do not care how the code was written.

## Where it went wrong

Three concrete failures, because the honest version is more useful than the
success story.

**1. A subtle SQL bug that unit tests structurally could not catch.**
`GET /products/{id}/reviews` returned 500 for every signed-out visitor. The
query computed `(rv.user_id = $4) AS mine_to_edit`; with no viewer, `$4` is
NULL, and in SQL `x = NULL` is NULL rather than false — which will not scan into
a Go `bool`. The adjacent line used `EXISTS(...)`, which *is* NULL-safe, so one
column worked and the one beside it did not. A code comment asserted the nil
viewer "resolves the comparisons to false" — true for one, wrong for the other.

The service tests passed throughout, because they stub the repository and never
execute SQL. The bug was found by *looking at the rendered page* and seeing a
red error where reviews should be. The fix was one `COALESCE`; the durable part
was adding a repository-level test against real Postgres that fails without it.

The lesson generalises: mock-based tests verify the code you wrote, not the
assumptions you made about the system underneath it. AI-assisted code produces
plausible-looking assumptions at speed, so the tests that matter most are the
ones that touch real infrastructure.

**2. Credentials committed to git.** An early commit inlined real OAuth and
captcha secrets into `docker-compose.yml`. Reviewing that diff carefully would
have caught it; moving quickly did not. The remediation was revocation plus
gitleaks over full history in CI, so the same mistake now fails the build rather
than sitting in a public repository.

**3. 500s with no cause in the logs.** Handlers returned a generic error body
and logged nothing about *why*, so the reviews bug above showed up in logs as a
bare `status:500`. Fast to write, expensive to debug. Error paths get less
attention than happy paths, from humans and models alike, and it shows.

## What transfers

- **Constraints beat instructions.** A rule that lives in a file the model
  re-reads holds; a rule mentioned in conversation does not survive the session.
- **Put the verification where the assumptions are.** Layered mocks give fast,
  confident, and sometimes meaningless green. At least one test per integration
  boundary must touch the real thing.
- **Automate the checks a reviewer would skip.** Secret scanning, dependency
  audits, and migration round-trips are exactly the reviews a human stops doing
  under time pressure — which is when they matter.
- **Look at the output.** The worst bug here was invisible to every test and
  obvious in a screenshot. For anything user-facing, rendering it and looking is
  a verification step, not a formality.
