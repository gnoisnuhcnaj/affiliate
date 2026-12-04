# Auth Staging via GitHub

Status: setup package, not a production release. Docker startup and real-provider acceptance have not been verified. No production account migration is performed by this package.

## Deployment boundary

Use a reviewed staging-only Git branch containing this guide, `scripts/setup-auth-staging.py`, and `tests/setup-auth-staging.test.py`. Do not push the unrelated app/auth implementation or migrations as part of this setup package. Do not configure this branch as the production Affiliate project's auto-deploy source.

The source travels through GitHub, but startup uses Docker Compose directly from the VPS terminal. Openship v0.9.3's source parser models memory/CPU but does not preserve `memswap_limit`/`pids_limit`; importing Compose through that path cannot be assumed to enforce the approved resource bounds. This package is not an Openship-managed app deployment, and does not use its production deployment directory.

References checked against tag v0.9.3:
- https://github.com/oblien/openship/blob/v0.9.3/packages/platform/src/engine/lib/compose-parser.ts
- https://github.com/oblien/openship/blob/v0.9.3/apps/web/content/docs/guides/compose-multi-service.mdx
- https://github.com/supabase/auth/tree/v2.189.0

## What setup creates

A new private directory `~/affiliate-auth-staging` (0700), new database volume/network and three services:

| Service | Image | RAM limit | CPU limit |
| --- | --- | --- | --- |
| PostgreSQL | postgres:16-alpine | 256 MiB | 0.35 |
| Auth | supabase/gotrue:v2.189.0 | 224 MiB | 0.35 |
| Gateway | nginx:1.28.0-alpine | 32 MiB | 0.05 |

Total configured container memory limit512MiB; CPU0.75; memory+swap limits equal RAM (no additional container swap). Host Docker/image-pull overhead is not covered by those limits. Versions are test candidates, not an endorsement of current security patch levels; inspect vulnerabilities/compatibility before production use. No application build, production mounts, external networks or restart loop. Resource sizing is provisional and may fail under limits.

Only gateway binds `127.0.0.1:54331`; PostgreSQL/Auth have no host ports. Gateway forwards `/auth/v1/` and requires a freshly generated staging anon/admin key. This is a small Auth testing proxy, not production Kong parity. Do not add a public domain/port for convenience. A later SSH tunnel or explicitly reviewed routing is required for laptop access; no tunnel is established by setup.

Secrets are generated on the VPS, not stored in Git: `.env`, `auth.env`, `keys.json`, `init.sql`, `nginx.conf` contain private staging material. Do not paste these files or expanded `docker compose config` output into chat. Parent directory remains0700; init SQL alone is0644 for PostgreSQL's entrypoint user to read. Keys have a seven-day lifetime. Never copy production keys, accounts or connection strings here.

## Before running

- User approved limited same-VPS staging; refresh the capacity check at execution time. Initial snapshot: approximately1GiB MemAvailable, swap occupied1GiB but no swap-out during10s sample, disk20GiB available. A short idle snapshot is not load evidence.
- Ensure no production deploy/build or backup workload is running concurrently. Need at least768MiB available RAM and5GiB disk; setup checks these but does not monitor subsequent host pressure.
- Use normal `ubuntu` user with existing Docker access, not root/sudo. No tooling installation or permission change is automated.
- A pre-existing staging directory, project labels, conflicting volume/network names or occupied loopback port cause refusal. Do not delete an existing directory/volume to make a retry work; inspect first.

## Get reviewed source from GitHub

After the exact branch/commit has been approved and pushed, clone it into a **new empty source directory**, never over a production checkout. The repository is private: use an existing approved GitHub authentication mechanism; no token in command URLs/history/chat. If the VPS lacks repository access, stop and arrange authorization instead of copying laptop credentials.

Use the exact reviewed commit (supplied after publishing), inspect the three files, and run offline tests first:

```bash
python3 -I tests/setup-auth-staging.test.py
```

Then, only for the approved staging target:

```bash
python3 -I scripts/setup-auth-staging.py --create-isolated-staging
```

This writes staging files and downloads images if absent, then creates/starts containers. It creates no Auth users and sends no mail. Settings is probed once; an immediate failure may just mean Auth startup is not finished, but is **not** reported as healthy. Do not blindly rerun the one-shot setup. Startup failure leaves files/volumes intact for inspection; no automatic deletion/rollback.

## Verify actual isolation and limits

```bash
docker compose --project-directory "$HOME/affiliate-auth-staging" -f "$HOME/affiliate-auth-staging/compose.yaml" ps
docker stats --no-stream
free -h
vmstat 1 10
```

The stats list includes production for comparison; identify staging by its Compose project name. Inspect container HostConfig memory/MemorySwap/NanoCpus/PidsLimit and gateway port binding without printing Config.Env. Record health, OOM state and production resource/latency before any tests. If production degrades, stop **staging only**, retaining its volume:

```bash
docker compose --project-directory "$HOME/affiliate-auth-staging" -f "$HOME/affiliate-auth-staging/compose.yaml" stop
```

Do not use `down -v`, `prune`, kill production containers, or increase limits silently after an OOM. Auth/DB logs may contain sensitive operational details; redact before sharing.

## Local Mac alternative

For a Mac with Docker Desktop already running, invoke `python3 -I -B scripts/setup-auth-staging.py --create-isolated-mac-staging` from the checkout. The script requires the local `desktop-linux` Unix socket, rejects Docker endpoint overrides, and refuses existing resources. Do not rerun it against an existing staging directory. The same loopback-only gateway and Docker resource limits apply. Use the exact `stop` command printed by setup (including `--context desktop-linux`) to stop just this project while preserving its files and volume.

## What remains after startup

Runtime live acceptance still needs explicit approved real test identities, exact localhost issuer/SDK routing verification, secure test credentials, app/Postgres migration and privilege tests, MFA recovery, backup/restore and runtime browser E2E. Loopback staging must not be treated as proof of public HTTPS/Kong routing. No fixture may use production Auth/database, and passing startup is not production readiness.
