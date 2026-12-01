# Contributing to LightFrame

Bug reports, fixes and new features are welcome.

## Before you start

- LightFrame is distributed under the PolyForm Shield License 1.0.0 (`LICENSE`) with the
  additional permissions of `LICENSE-ADDITIONAL-PERMISSIONS.md`: you can use it, build
  and sell websites and modules with it, and contribute. You cannot use it to build another
  CMS, page builder or website platform.
- Your first pull request asks you to sign the Contributor License Agreement (`CLA.md`). You
  sign once, by replying in the pull request.
- Code copied from another project must keep its license and be listed in
  `THIRD_PARTY_NOTICES.md`.

## Workflow

1. Fork the repository and create a branch from `main`.
2. Set up your local instance (see below), then `npm run dev`.
3. Before opening the pull request: `npm run check` and `npm test` must pass.
4. Commit messages follow `type(scope): description` (`feat`, `fix`, `refactor`, `docs`,
   `test`, `chore`), one commit per logical change.

## Your local instance

Everything runs on your computer: the database and the media files are local copies kept in
`.wrangler/`, nothing is created on a Cloudflare account.

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:local
npm run dev
```

In `.dev.vars`, give `BETTER_AUTH_SECRET` a value of 32 characters or more
(`openssl rand -base64 32`); the other keys are optional. `npm run db:local` creates the database
schema, run it again after pulling new files in `migrations/`. Then open
http://localhost:5173: a new instance sends you to `/setup` to create your admin account and
your site. Delete `.wrangler/` to start again from an empty instance.

Two features have no local equivalent: editing a page with several people at once (the editor
falls back to plain saving) and AI generation, which calls Cloudflare Workers AI with your own
account when you are signed in with `npx wrangler login`.

## See the work in progress

The demo instance, https://lightframe.antoinep-templates.workers.dev, is a preview site: it runs
`main`, which is ahead of the latest release. Look there to see a change before it is published.

## Security issues

Do not open a public issue for a vulnerability. Write to contact@soflution.com.
