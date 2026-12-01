# Install LightFrame on your Cloudflare account

This folder is a complete LightFrame release: the Worker is already built, there is nothing to compile.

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

To update with one click, or automatically, the instance needs a Cloudflare API token:

1. In the Cloudflare dashboard, open **My Profile → API Tokens → Create Token → Custom token**.
2. Permissions: **Account → Workers Scripts → Edit** and **Account → D1 → Edit**.
   Account resources: only the account that hosts LightFrame.
3. Save it on the instance, from this folder:

```bash
npx wrangler secret put CF_UPDATE_TOKEN
```

The token stays in Cloudflare's secret store: nobody can read it back, not even from the admin.
With **Automatic updates** checked, the instance installs new versions by itself; unchecked, it
only tells you a version is available and waits for your click. Every update is downloaded from
the official release, checked against its signature and fingerprint, and the instance goes back
to the previous version if the new one does not answer.

Without a token, update by hand: download the new release, copy your `wrangler.toml` into its
folder, and run `node install.mjs` there.

## Free plan limits

LightFrame runs on the Workers Free plan, within Cloudflare's daily limits: 100,000 requests,
10 ms of CPU per request, 10 minutes of browser rendering (AI page previews) and 10,000 Workers AI
neurons per day; D1 databases up to 500 MB; 10 GB of R2 storage. One-click updates handle about
15 MB inside the Worker and may exceed the free CPU allowance: if an update stops with a CPU
error, update by hand or switch the account to Workers Paid.
