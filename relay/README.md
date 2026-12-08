# LightFrame Update Relay

Stateless, zero-dependency HTTP relay that lets self-hosted LightFrame instances on **Cloudflare Workers Free** (10 ms CPU limit) perform one-click and automatic updates without paying for Workers Paid.

## Security guarantees

- **No tokens stored**: each Cloudflare API token lives strictly in RAM for the duration of its deployment job, is cleared in `finally`, and is never written to disk or logs.
- **Official signed releases only**: the relay ignores any client-supplied URL, fetches `latest.json` from `Soflutionltd/lightframe-releases`, verifies the Ed25519 signature and exact archive SHA-256 checksum, and caches each verified `.zip` on disk once for all instances.
- **Abuse protection**: per-IP and per-target rate limits, bounded concurrency queue, strict SSRF filtering on `origin` health probes, and bearer-token-protected job polling.
- **Isolated deployment**: runs as non-root with read-only root filesystem, capped CPU/RAM, and zero open host ports when paired with `cloudflared`.

## Self-hosting the relay

```bash
CLOUDFLARE_TUNNEL_TOKEN=<token> docker compose -f relay/docker-compose.yml up -d --build
```

Point any self-hosted LightFrame instance at your relay with `UPDATE_RELAY_URL=https://your-relay.example.com`, or disable the relay completely (direct in-Worker updates on Workers Paid) with `UPDATE_RELAY_URL=direct`.
