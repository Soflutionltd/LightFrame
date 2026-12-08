# Install LightFrame on your Cloudflare account

This folder is a complete LightFrame release: the Worker is already built, there is nothing to compile.

To install it on your own Linux server with Docker instead of Cloudflare, see `vps/README.md` (beta).

## What you need

- A Cloudflare account (the free plan works, see "Free plan limits" below).
- [Node.js](https://nodejs.org) 20 or newer on your computer.

## Check the file you downloaded

The SHA-256 fingerprint of the archive is shown on the LightFrame download page and stored in the
signed `latest.json` of the release. Compare it before you install:

```bash
shasum -a 256 lightframe-v*.zip
```

## Install

```bash
node install.mjs --name my-site
```

The script opens the Cloudflare sign-in page in your browser, then creates on **your** account:
a D1 database (`my-site-db`), an R2 bucket (`my-site-media`), the `BETTER_AUTH_SECRET` key, the
database schema and the Worker. Add `--dry-run` to see every step without changing anything, and
`--location` (`weur`, `eeur`, `wnam`, `enam`, `apac`, `oc`) to choose where the database lives.

When it ends, open the address it prints followed by `/setup` to create your admin account and
your site. Keep this folder: its `wrangler.toml` now describes your instance.

## Updates

In the admin, **Extensions** shows the installed version and the latest one.

To update with one click, or automatically, the instance needs a Cloudflare API token with only
**Account -> Workers Scripts -> Edit** and **Account -> D1 -> Edit** on this account:

- During `node install.mjs`, the script automatically creates this token if `CLOUDFLARE_API_TOKEN`
  has token-creation rights, or opens a pre-filled one-click Cloudflare link and saves it as
  `CF_UPDATE_TOKEN` right away.
- If you skipped it during install, open **Admin -> Extensions**, click **Set up** on the
  Lightframe row, use the pre-filled Cloudflare link, and paste the token (encrypted in D1), or
  save it as a Worker secret from this folder:

```bash
npx wrangler secret put CF_UPDATE_TOKEN
```

The token is never readable back from the admin.
With **Automatic updates** checked, the instance installs new versions by itself; unchecked, it
only tells you a version is available and waits for your click. Every update is downloaded from
the official release, checked against its signature and fingerprint, and the instance goes back
to the previous version if the new one does not answer.

Without a token, update by hand: download the new release, copy your `wrangler.toml` into its
folder, and run `node install.mjs` there.

## Free plan limits

LightFrame runs on the Workers Free plan, within Cloudflare's daily limits: 100,000 requests,
10 ms of CPU per request, 10 minutes of browser rendering (AI page previews) and 10,000 Workers AI
neurons per day; D1 databases up to 500 MB; 10 GB of R2 storage. One-click and automatic updates
work on the free plan via the free stateless LightFrame update relay (which verifies the official
signed release and never stores your token). If you are on Workers Paid and prefer in-Worker direct
updates with no relay, set `UPDATE_RELAY_URL=direct` in your Worker variables, or point it to your
own self-hosted relay (see `relay/README.md`).
