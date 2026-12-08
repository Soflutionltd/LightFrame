# Install LightFrame on your own server (beta)

This folder runs a LightFrame release on any Linux server with Docker, outside Cloudflare. It uses
[celld](https://github.com/denoland/celld), the open-source runtime that runs Cloudflare Workers
(D1, R2, Durable Objects, Cron Triggers, static files) on your own machines, behind
[Caddy](https://caddyserver.com), which gets and renews the HTTPS certificate by itself.

celld is a beta (version 0.6.3 here). For a site in production, the Cloudflare installation
(`INSTALL.md`) stays the reference.

## What you need

- A Linux server, x86-64 or ARM64, with [Docker and its compose plugin](https://docs.docker.com/engine/install/).
- A domain name whose A (and AAAA) record points to the server, ports 80 and 443 open. If the
  domain is on Cloudflare, set the record to **DNS only** (grey cloud): through the Cloudflare
  proxy, every visitor would reach the server with a Cloudflare address, and the sign-in limits
  would count them all as one.
- A storage bucket. celld keeps all the data (database, media, sessions) in an S3 bucket that
  supports conditional writes. This kit takes Cloudflare R2, Amazon S3 or Tigris (endpoints in
  `vps/.env.example`). Backblaze B2, Hetzner and DigitalOcean Spaces do not qualify, and celld
  does not support a self-hosted S3 server in production.

Cloudflare R2 is the simplest: free up to 10 GB-month of storage, 1 million write operations and
10 million read operations per month ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)).
celld renews its node lease in the bucket every few seconds, so an idle site already uses a good
part of the free write operations; beyond them, R2 charges USD 4.50 per million.

To prepare R2: create a bucket, then an R2 API token with **Object Read & Write** on this bucket
only. Note the bucket name, the account ID, the access key ID and the secret access key.

## Install

Copy the release folder (the unzipped `lightframe-vX.Y.Z.zip`) to the server, then from it:

```bash
sh vps/install.sh
```

The script creates `vps/.env`, generates `BETTER_AUTH_SECRET`, asks for the domain and the bucket
(`s3://bucket-name`, endpoint `https://ACCOUNT_ID.r2.cloudflarestorage.com` for R2), builds the
image and starts LightFrame and Caddy. Open `https://your-domain/setup` to create your admin
account and your site.

At every start, the container deploys its release to the bucket, starts celld and applies the D1
migrations. During an update, the site can answer errors for a few seconds until they are applied.

## Update

Unzip the new release next to the old one, copy `vps/.env` into its `vps/` folder, and run
`sh vps/install.sh` from the new folder. The data stays in the bucket.

Never change `BETTER_AUTH_SECRET` afterwards: sessions, two-factor secrets and stored keys depend on it.

## Differences with Cloudflare

- **AI**: no Workers AI. Save an OpenAI or Google key in the admin to use the assistants and translations.
- **Page captures for AI assistants**: not available (no Browser Rendering).
- **Domains**: the domain is the one in `vps/.env`; the admin does not manage DNS records.
- **E-mails**: send them through Resend or your SMTP server (admin, E-mails).
- **Updates**: the admin shows new versions; install them as described above.

## Security

- `vps/.env` holds the secret and the bucket keys: it is readable by its owner only (mode 600).
- celld has no secret store: `BETTER_AUTH_SECRET` travels in the deployment saved in the bucket.
  Keep the bucket private and its keys limited to this bucket.
- Only Caddy is exposed. It sets `CF-Connecting-IP` from the connection, so the sign-in limits and
  the anti-spam checks see the visitor's real address, which a visitor cannot forge.

## Useful commands

```bash
docker compose -f vps/compose.yaml logs -f lightframe   # LightFrame and celld logs
docker compose -f vps/compose.yaml restart lightframe   # restart
docker compose -f vps/compose.yaml down                 # stop (the data stays in the bucket)
```
