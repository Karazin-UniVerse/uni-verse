# VPS deployment

GitHub Actions deploys `develop` to a single VPS (Ubuntu 24.04, Docker Compose)
after the `quality` job in `.github/workflows/ci.yml` succeeds. PRs, `main` and
tags do not deploy. The reusable `.github/workflows/deploy.yml` builds the
backend and frontend images from the checked-out commit, pushes them to GitHub
Container Registry (GHCR) and asks the server to run them.

Deployment is disabled until the repository variable `VPS_DEPLOY_ENABLED` is
`true`.

## How a deployment works

1. CI builds `ghcr.io/karazin-universe/uni-verse/backend:<sha>` and
   `ghcr.io/karazin-universe/uni-verse/frontend:<sha>` and pushes them with the
   job's `GITHUB_TOKEN`.
2. If `develop` has moved on, CI skips the obsolete deployment.
3. CI connects over SSH with a deploy key pinned to the server's host key. On the
   server that key can only run `/opt/universe/deploy.sh`. CI passes the commit
   SHA and, on stdin, the short-lived GHCR token and the public settings
   (`FRONTEND_URL`, `NEXT_PUBLIC_API_URL`, `GOOGLE_CLIENT_ID`,
   `CORS_ALLOWED_ORIGINS`).
4. `deploy.sh` downloads `deploy/docker-compose.yml` and `deploy/Caddyfile` for
   that SHA, writes the settings to `ci.env`, pulls the images and runs
   `docker compose up --wait`. If the new containers do not become healthy, it
   restores the previous files and image tag and the job fails.
5. CI probes `NEXT_PUBLIC_API_URL` and `FRONTEND_URL`.

CI does not apply database schema changes and never receives database
credentials. Deployments are **not** database backups.

## Server layout

Everything lives in `/opt/universe`:

| Path                                   | Owner  | Content                                                      |
| -------------------------------------- | ------ | ------------------------------------------------------------ |
| `deploy.sh`                            | manual | Copy of `deploy/deploy.sh`, mode `700`                       |
| `.env`                                 | manual | Server secrets, mode `600` (see below)                       |
| `certs/origin.pem`, `certs/origin.key` | manual | Cloudflare Origin certificate and key                        |
| `docker-compose.yml`, `Caddyfile`      | CI     | Copies of `deploy/` for the live commit (`*.previous`: last) |
| `ci.env`                               | CI     | Public settings from the GitHub `develop` environment        |
| `.image-tag`                           | CI     | Commit SHA that is live                                      |

Only Caddy publishes public ports (80, 443). The backend and the frontend are
reachable only inside the Compose network: Docker bypasses UFW for published
ports, so do not publish them. PostgreSQL is bound to `127.0.0.1:5432` on the
server only, so a database client can reach it through an SSH tunnel (host
`localhost`, port `5432`, user and database `universe`). Never bind it to
`0.0.0.0`.

`.env` holds the backend runtime secrets. Compose also reads `POSTGRES_PASSWORD`
from it:

```dotenv
POSTGRES_PASSWORD=<openssl rand -hex 24>
DATABASE_URL=postgresql://universe:<POSTGRES_PASSWORD>@db:5432/universe
AT_SECRET=<random, 32+ chars>
RT_SECRET=<random, 32+ chars>
MOODLE_BASEURL=https://moodle.universemvp.tech
MOODLE_TIMEOUT=15000
GOOGLE_ALLOWED_DOMAINS=karazin.ua,student.karazin.ua
```

Add the `GRIP_*` and `GEMINI_API_KEYS` values from `.env.example` when the Grip
gateway runs on this server. Ask the Project coordinator for private values.
Leave out `GRIP_TRUSTED_PROXY_ADDRESSES`: `docker-compose.yml` sets it so that
the backend trusts Caddy, which passes the client IP from Cloudflare's
`CF-Connecting-IP` header. Caddy accepts that header only from Cloudflare's
ranges, listed in `deploy/Caddyfile`; update them when
[Cloudflare's list](https://www.cloudflare.com/ips/) changes.

## One-time server setup

1. Install Docker (`curl -fsSL https://get.docker.com | sh`) and allow only the
   SSH port, `80` and `443` in UFW.
2. Create `/opt/universe/.env` (mode `600`) as above.
3. In Cloudflare, add a Configuration Rule that sets SSL to **Full (strict)**
   for `universemvp.tech`, `www.universemvp.tech`, `api.universemvp.tech` and
   `prototype.universemvp.tech`. Keep the zone-wide mode at **Full**:
   zone-wide strict mode would break `moodle`, whose origin certificate has expired. Create an Origin
   certificate for `universemvp.tech` and `*.universemvp.tech`, and save it as
   `/opt/universe/certs/origin.pem` and `/opt/universe/certs/origin.key`
   (mode `600`). Point the `universemvp.tech`, `www.universemvp.tech` (redirects
   to the apex), `api.universemvp.tech` and `prototype.universemvp.tech`
   records (proxied) to the server.
4. Install the deploy script from a checkout of `develop`:

   ```bash
   scp deploy/deploy.sh <server>:/opt/universe/deploy.sh
   ssh <server> chmod 700 /opt/universe/deploy.sh
   ```

   Repeat this step whenever `deploy/deploy.sh` changes: CI does not update it.

5. Create a dedicated deploy key (no passphrase) on your machine and allow it to
   run only the deploy script. Append this line to `/root/.ssh/authorized_keys`:

   ```text
   command="/opt/universe/deploy.sh",restrict ssh-ed25519 AAAA... github-actions-deploy
   ```

6. After the first deploy, which creates the `universe_default` network, start
   the prototype. It is a separate Compose project from
   `Karazin-UniVerse/uni-prototype`; Caddy proxies `prototype.universemvp.tech`
   to its `prototype` service on that network:

   ```bash
   git clone https://github.com/Karazin-UniVerse/uni-prototype.git /opt/prototype
   cd /opt/prototype && docker compose up -d
   ```

## GitHub configuration

In **Settings → Environments → develop** (deployment branches restricted to
`develop`):

| Kind     | Name                   | Value                                                                           |
| -------- | ---------------------- | ------------------------------------------------------------------------------- |
| Secret   | `VPS_SSH_KEY`          | Private part of the deploy key                                                  |
| Variable | `VPS_HOST`             | Server IP address                                                               |
| Variable | `VPS_SSH_PORT`         | SSH port                                                                        |
| Variable | `VPS_KNOWN_HOSTS`      | Output of `ssh-keyscan -p <port> -t ed25519 <host>`, checked against the server |
| Variable | `NEXT_PUBLIC_API_URL`  | `https://api.universemvp.tech`                                                  |
| Variable | `FRONTEND_URL`         | `https://universemvp.tech`                                                      |
| Variable | `GOOGLE_CLIENT_ID`     | Optional web OAuth client ID                                                    |
| Variable | `CORS_ALLOWED_ORIGINS` | Optional comma-separated extra origins                                          |

Use origins without trailing slashes. `NEXT_PUBLIC_API_URL` must not end in
`/api`: that is the backend Swagger route, not an API prefix. The workflow
rejects `FRONTEND_URL` with a trailing slash or an explicit scheme-default port,
because the backend compares it with the browser's Origin header. Every
`CORS_ALLOWED_ORIGINS` entry must be a canonical `http(s)` origin. Values must be
single lines.

Then set the **repository** variable `VPS_DEPLOY_ENABLED` to `true` (**Settings →
Secrets and variables → Actions → Variables**).

## Database migrations

Schema history is tracked via Prisma migrations under
`packages/backend/prisma/migrations/`. The order is migrate first, then deploy.
A merge to `develop` can deploy by itself, so apply the migrations of an approved
PR **before** merging it:

1. Update the PR branch with `develop`, so it contains every migration that is
   already applied.
2. Review the migration SQL. The live release keeps running on the new schema
   until the deploy finishes, so the change must be backward compatible. Ship a
   drop or a rename in a later PR, once no live code uses the old schema.
3. On the server, take a backup and apply the migrations of the PR's head commit.
   The live image does not contain them yet, so the commands download them and
   mount them into it. The parentheses make the block stop at the first error
   without closing your shell:

   ```bash
   (
   set -euo pipefail
   cd /opt/universe
   SHA=<40-character head commit of the PR>
   IMAGE_TAG=$(cat .image-tag)
   export IMAGE_TAG
   trap 'rm -rf "migrations-$SHA"' EXIT
   docker compose exec -T db pg_dump -U universe -Fc universe > "backup-$(date +%F-%H%M%S).dump"
   mkdir "migrations-$SHA"
   curl -fsSL "https://codeload.github.com/Karazin-UniVerse/uni-verse/tar.gz/$SHA" |
     tar -xz -C "migrations-$SHA" --strip-components=5 "uni-verse-$SHA/packages/backend/prisma/migrations"
   docker compose run --rm -v "$PWD/migrations-$SHA:/app/packages/backend/prisma/migrations:ro" backend pnpm db:migrate:deploy
   echo "Migrations applied"
   )
   ```

4. Merge the PR only after the block prints `Migrations applied`. If the PR gets
   new commits before the merge, repeat step 3 with the new head commit. Never edit
   a migration that is already applied: add a new one.

For a database created before migrations existed, compare its schema with the
baseline migration and mark the baseline applied once with
`pnpm --filter @universe/backend db:migrate:resolve-init` before running
`db:migrate:deploy`.

## Google sign-in

Set the same public web OAuth Client ID in GitHub's `develop` environment
variable `GOOGLE_CLIENT_ID`. CI passes it to backend `GOOGLE_CLIENT_ID` and to
frontend build argument `NEXT_PUBLIC_GOOGLE_CLIENT_ID`. No client secret is
used by the current ID-token verification flow. Add the frontend origin to the
OAuth client's **Authorized JavaScript origins** in Google Auth Platform.

Changing a `NEXT_PUBLIC_*` value requires a new frontend image. Changing a
GitHub variable does not start CI: rerun the latest `develop` push workflow or
merge a reviewed follow-up. Corporate domain restrictions still apply.

## Troubleshooting and rollback

- Logs: `cd /opt/universe && docker compose logs --tail 200 backend frontend caddy`.
- Status: `docker compose ps` (all services should be `healthy` or `running`).
- Roll back to an earlier commit whose images are still in GHCR: rerun that
  commit's deploy job, or on the server run
  `IMAGE_TAG=<sha> docker compose up -d --wait` after restoring
  `docker-compose.yml.previous`, `Caddyfile.previous` and `ci.env.previous` if
  the files changed. Caddy does not reread a changed `Caddyfile` on its own:
  after any deploy or rollback that changes it, validate and reload it:

  ```bash
  docker exec universe-caddy-1 caddy validate --config /etc/caddy/Caddyfile &&
    docker exec universe-caddy-1 caddy reload --config /etc/caddy/Caddyfile
  ```

- A failed deploy restores the previous release automatically; it does not undo
  configuration or database changes.

## Local workflow regression tests

```bash
pnpm test:deploy
```

The tests run the workflow's validation and deploy steps and `deploy/deploy.sh`
with stubbed `git`, `ssh`, `curl` and `docker` commands.
