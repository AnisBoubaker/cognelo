# Deploying Cognelo on Ubuntu with Apache

This guide deploys a production Cognelo instance across two Ubuntu VPSs. It uses:

- Apache as the public TLS reverse proxy;
- PostgreSQL installed directly on the host;
- two systemd-managed Node.js processes per Cognelo instance;
- one database, Unix account, storage directory, environment file, and port pair per instance;
- a dedicated application VPS for Apache, Cognelo, PostgreSQL, and durable uploaded files;
- a dedicated sandbox VPS for Dockerized Judge0 and Playwright execution; and
- a WireGuard point-to-point network between the two VPSs.

The examples use `instance1.example.com` and the instance key `instance1`. Every example hostname, address, account, database, path, and port is a placeholder and must be replaced with values assigned to the target installation.

Functional and browser testing in this guide belongs in local or isolated preprod environments. Never add test accounts, synthetic submissions, grades, or other test data to production. Successful preprod verification is sufficient for an authorized deployment; production validation is read-only health, version, logs, or integrity checks. Only an explicit user request for production browser testing overrides this standing rule for the requested scope. See the [production validation boundary](DEPLOYMENT_UPGRADE_UBUNTU_APACHE.md#production-validation-boundary).

Authentication throttling uses persistent, expiring account/source buckets. Activity IP controls use the same explicitly trusted proxy source. The default ignores forwarded IP headers. To enable distinct sources behind the exclusive Apache proxy, configure `AUTH_TRUST_PROXY=true` in the private application environment and overwrite the header in that virtual host:

```apache
RequestHeader unset X-Cognelo-Client-IP
RequestHeader set X-Cognelo-Client-IP "expr=%{REMOTE_ADDR}"
LimitRequestBody 37748736
```

Keep direct API listeners inaccessible to untrusted clients when trusting this header. Database migrations and encrypted-key backfill run through `npm run db:migrate:all`; retain the instance credential key and backup/rehearsal gates. See [Security boundaries](SECURITY_BOUNDARIES.md).

## 1. Recommended topology

```text
Application VPS (recommended start: 4 vCPU, 8 GB RAM)
Internet
   |
   v
Apache :80/:443
   |-- /api/*  --> 127.0.0.1:3101  Cognelo API (systemd)
   `-- /*      --> 127.0.0.1:3100  Cognelo web (systemd)

Cognelo API
   |-- 127.0.0.1:5432/cognelo_instance1  host PostgreSQL
   |-- /srv/cognelo/instance1/shared/storage
   |-- 10.80.0.2:2358  --\
   `-- 10.80.0.2:3456  ---+-- WireGuard wg0 --> Sandbox VPS
                                             |-- Judge0 containers
                                             `-- Playwright runner container

WireGuard point-to-point network
   application wg0: 10.80.0.1/30
   sandbox wg0:     10.80.0.2/30

Sandbox VPS (recommended start: 4 vCPU, 8 GB RAM)
   public interface: SSH administration and WireGuard UDP only
   wg0: Judge0 :2358 and Playwright :3456, reachable only from 10.80.0.1
```

Apache is the reference reverse proxy for this runbook. It provides the required HTTP reverse proxying, path-based routing, TLS termination, and upload handling. Nginx and Caddy can satisfy the same application requirements, but their configuration is outside the scope of this document. Next.js recommends placing a reverse proxy in front of a self-hosted Node server, and its Node deployment retains all framework features: [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting) and [Next.js deployment modes](https://nextjs.org/docs/app/getting-started/deploying).

PostgreSQL should run on the application VPS for this topology. Docker remains appropriate for untrusted-code sandboxes because their dependency and isolation requirements are materially different from the web application. The reference deployment binds both sandbox APIs only to the sandbox VPS's WireGuard address. Their ports are never published on its public interface, and WireGuard accepts the application VPS as the only peer.

For one class of approximately 40 students, start with 4 vCPU, 8 GB RAM, and at least 75 GB NVMe on each VPS. The supplied sandbox configuration has two Judge0 workers and one Playwright runner limited to 2 vCPU/2 GB. This is intended for ordinary classroom use with intermittent submissions, not an assurance that 40 simultaneous browser or code executions will complete without queueing. Load-test representative activities in isolated preprod before a synchronized assessment; the sandbox VPS is the first host to scale when queue latency or browser failures become unacceptable.

Sections 3–13 produce a working Cognelo instance without code execution. Section 14 completes the deployment with Judge0 and the Playwright runner. Keep the dependent plugins disabled until Section 14's smoke tests pass.

## 2. Allocate instance-specific values

Keep a private inventory like this before starting:

| Setting                    |             First instance |             Second example |
| -------------------------- | -------------------------: | -------------------------: |
| Application FQDN           |       `instance1.example.com` |       `instance2.example.com` |
| Instance key               |                   `instance1` |                   `instance2` |
| Unix account               |                   `instance1` |                   `instance2` |
| Web port                   |                   `3100` |                   `3200` |
| API port                   |                   `3101` |                   `3201` |
| Database                   |          `cognelo_instance1` |          `cognelo_instance2` |
| Database role              |          `cognelo_instance1` |          `cognelo_instance2` |
| Installation root          |     `/srv/cognelo/instance1` |     `/srv/cognelo/instance2` |
| Application WireGuard IP   |              `10.80.0.1` |              `10.80.0.5` |
| Sandbox WireGuard IP       |              `10.80.0.2` |              `10.80.0.6` |
| WireGuard subnet           |           `10.80.0.0/30` |           `10.80.0.4/30` |
| Sandbox WireGuard UDP port |                  `51820` |                  `51821` |
| Judge0 port                |                   `2358` |                   `2359` |
| Playwright port            |                   `3456` |                   `3457` |
| Sandbox Compose project    |           `instance1-sandbox` |           `instance2-sandbox` |

Every instance needs a different web/API port pair, WireGuard subnet and keys, sandbox service ports, database, database role, JWT secret, environment file, and storage directory. Do not reuse a web build between hostnames: `NEXT_PUBLIC_API_URL` is embedded when the web application is built.

## 3. Configure DNS

At the authoritative DNS server for `cognelo.org`, create:

```text
instance1.example.com.  A     APPLICATION_PUBLIC_IPV4
```

Create an `AAAA` record only if the Ubuntu server has working public IPv6 and its firewall permits ports 80 and 443 over IPv6. The DNS server does not need to run on the Cognelo host.

Verify propagation from another machine:

```bash
dig +short A instance1.example.com
dig +short AAAA instance1.example.com
```

Do not request a TLS certificate until the `A`/`AAAA` answers point to the new server and inbound port 80 works.

The sandbox does not need a public application hostname. A name such as `runner1.example.com` may be kept for operator convenience, but Cognelo must not call it and no Apache/Nginx virtual host should expose Judge0 or Playwright there. WireGuard uses the sandbox's fixed public IPv4 endpoint, and Cognelo uses its private WireGuard address.

## 4. Prepare Ubuntu

The guide assumes a supported Ubuntu LTS release and a sudo-capable operator account.

```bash
sudo apt update
sudo apt full-upgrade -y
sudo apt install -y apache2 postgresql postgresql-contrib git curl ca-certificates build-essential openssl ufw poppler-utils
```

Install Node.js 24 LTS. Next.js 16 requires Node.js 20.9 or newer; Cognelo is currently developed and verified on Node 24. The following uses the NodeSource Ubuntu packages. Download the setup script before running it so it can be inspected:

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource_setup.sh
less /tmp/nodesource_setup.sh
sudo -E bash /tmp/nodesource_setup.sh
sudo apt install -y nodejs
node --version
npm --version
```

The Node requirement is documented by [Next.js](https://nextjs.org/docs/app/getting-started/installation); NodeSource publishes its supported Ubuntu package procedure in its [binary distributions repository](https://github.com/nodesource/distributions/blob/master/DEV_README.md). An established organization-managed Node package source may be substituted for NodeSource.

Enable only the public ports:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Apache Full'
sudo ufw enable
sudo ufw status verbose
```

Never expose PostgreSQL, the Node ports, Judge0, or the web-design runner publicly. Ubuntu documents `ufw` as its default firewall frontend in the [Ubuntu Server firewall guide](https://ubuntu.com/server/docs/security-firewall/).

Enable the required Apache modules:

```bash
sudo a2enmod proxy proxy_http headers ssl rewrite
sudo systemctl enable --now apache2 postgresql
```

## 5. Create an isolated PostgreSQL database

Generate a URI-safe database password:

```bash
openssl rand -hex 32
```

Open PostgreSQL's administrative console:

```bash
sudo -u postgres psql
```

Run the following SQL, replacing `PASTE_DATABASE_PASSWORD`:

```sql
CREATE ROLE cognelo_instance1 LOGIN PASSWORD 'PASTE_DATABASE_PASSWORD';
CREATE DATABASE cognelo_instance1 OWNER cognelo_instance1 ENCODING 'UTF8';
REVOKE ALL ON DATABASE cognelo_instance1 FROM PUBLIC;
\connect cognelo_instance1
GRANT USAGE, CREATE ON SCHEMA public TO cognelo_instance1;
\q
```

Ubuntu's PostgreSQL package is sufficient. The PostgreSQL project documents both the Ubuntu package and its optional upstream Apt repository in [PostgreSQL Ubuntu downloads](https://www.postgresql.org/download/linux/ubuntu/).

Confirm that PostgreSQL listens only locally:

```bash
sudo -u postgres psql -tAc "SHOW listen_addresses;"
sudo ss -ltnp | grep 5432
```

`localhost` is the desired `listen_addresses` value for this single-host layout. Do not add a UFW rule for port 5432.

## 6. Create the instance account and directories

```bash
sudo useradd --system --create-home \
  --home-dir /srv/cognelo/instance1 \
  --shell /usr/sbin/nologin \
  instance1

sudo install -d -m 0750 -o instance1 -g instance1 \
  /srv/cognelo/instance1/deployments \
  /srv/cognelo/instance1/shared \
  /srv/cognelo/instance1/shared/storage
```

The service account must not be shared by other Cognelo instances.

## 7. Create the production environment file

Create the file with restrictive permissions:

```bash
sudo install -m 0640 -o instance1 -g instance1 \
  /dev/null /srv/cognelo/instance1/shared/.env
sudo nano /srv/cognelo/instance1/shared/.env
```

Generate a JWT secret separately:

```bash
openssl rand -hex 48
```

Generate a separate email-credential encryption key and preserve it in protected configuration backups:

```bash
openssl rand -hex 32
```

Use this environment template. Replace every placeholder and keep the public URLs free of trailing slashes:

```dotenv
NODE_ENV=production
DATABASE_URL="postgresql://cognelo_instance1:DATABASE_PASSWORD@127.0.0.1:5432/cognelo_instance1?schema=public&connection_limit=10&pool_timeout=10"
JWT_SECRET="PASTE_96_CHARACTER_HEX_SECRET"
EMAIL_CREDENTIALS_ENCRYPTION_KEY="PASTE_64_CHARACTER_HEX_KEY"
NEXT_PUBLIC_API_URL="https://instance1.example.com"
API_PUBLIC_URL="https://instance1.example.com"
CORS_ORIGIN="https://instance1.example.com"
MEDIA_STORAGE_ROOT="./storage/media"

COGNELO_BACKGROUND_JOBS_DISABLED=false
COGNELO_BACKGROUND_JOBS_CONCURRENCY=1
COGNELO_BACKGROUND_JOBS_INTERVAL_MS=1000
COGNELO_BACKGROUND_JOBS_WORKER_ID="instance1-api-worker"
```

Runner addresses are configured after the sandbox deployment in Section 14. For another instance, use its allocated WireGuard subnet and sandbox ports. Leave the corresponding activity plugin disabled until that dependency is secured and reachable.

`API_PUBLIC_URL` is embedded in short-lived Safe Exam Browser configuration links. In the documented same-origin Apache topology it must equal the public HTTPS application origin and `NEXT_PUBLIC_API_URL`. An internal Node address or an HTTP origin will make `sebs://` launch/configuration retrieval fail on student devices.

`EMAIL_CREDENTIALS_ENCRYPTION_KEY` encrypts SMTP passwords, Microsoft Graph client secrets, and execution-runner authentication tokens stored in the database, and keys the HMAC hashes for one-time email-verification codes. It must be unique per Cognelo instance, must not be derived from `JWT_SECRET`, and must remain unchanged while encrypted credentials or outstanding verification challenges exist. Losing it makes stored credentials unreadable and outstanding codes unusable; restore it together with the database or re-enter the credentials after setting a new key.

After deployment, an administrator configures **Settings → Email delivery**:

- For SMTP, use an authenticated relay, prefer STARTTLS on port 587 or direct TLS on port 465, and use a sender domain authorized by that relay.
- For Microsoft Graph, create a Microsoft Entra application, grant Microsoft Graph `Mail.Send` application permission with administrator consent, create a client secret, and restrict the application to the intended sender mailbox using the institution's current Exchange application-access controls. The configured sender email must identify that mailbox. Microsoft 365 controls the final displayed mailbox name.
- Send the admin test message to an external address and confirm both receipt and authentication results in the received headers.

Synthetic recipients such as `cognelo.local` are always captured under the instance’s `shared/storage/email-outbox/`, including when a real provider is configured. The API account must be able to write there; do not expose the outbox through Apache. Use an actual external mailbox to verify provider delivery. See [Email delivery and test recipients](EMAIL_DELIVERY.md) for the complete domain policy and retention behavior.

Configure and test email delivery before administrators create accounts or participants self-activate accounts. New self-activated accounts receive a six-digit verification code after authentication and cannot access normal application routes until verification succeeds. The code expires after 10 minutes, resends are limited to once per minute, and five incorrect attempts require a new code. Existing accounts are marked verified by the migration, and the production bootstrap administrator starts verified, so upgrading or bootstrapping does not depend on email already being configured. Student accounts created through the explicit **CSV includes assigned passwords** import mode start verified and do not send verification mail; this mode is intended for teacher-managed pseudonymous credentials.

Transport configuration alone does not establish sender reputation. Publish SPF for the actual relay, enable DKIM through the sending service or Microsoft 365 tenant, and publish an aligned DMARC policy for the visible sender domain. Start DMARC in monitoring mode and tighten it after reviewing reports. Avoid mixing unrelated systems under one sending subdomain, keep mailing lists clean, and investigate repeated bounces before enabling future automated notifications.

Check permissions:

```bash
sudo chown instance1:instance1 /srv/cognelo/instance1/shared/.env
sudo chmod 0640 /srv/cognelo/instance1/shared/.env
```

## 8. Deploy a Git tag

Use a deployment key with read-only repository access if the repository is private. Clone the complete repository once for the instance; do not use `--depth 1`. The local history and tags are useful for verifying deployments, comparing versions, and preparing a rollback without depending on a fresh clone.

```bash
sudo -u instance1 git clone \
  https://github.com/AnisBoubaker/cognelo.git \
  /srv/cognelo/instance1/repository

sudo -u instance1 git -C /srv/cognelo/instance1/repository \
  fetch --prune --tags
sudo -u instance1 git -C /srv/cognelo/instance1/repository \
  rev-parse --verify 'refs/tags/cognelo-0.5.0^{commit}'
sudo -u instance1 git -C /srv/cognelo/instance1/repository \
  worktree add --detach \
  /srv/cognelo/instance1/deployments/cognelo-0.5.0 \
  refs/tags/cognelo-0.5.0

sudo -u instance1 ln -s ../../shared/.env \
  /srv/cognelo/instance1/deployments/cognelo-0.5.0/.env
sudo -u instance1 ln -s ../../shared/storage \
  /srv/cognelo/instance1/deployments/cognelo-0.5.0/storage
```

`cognelo-0.5.0` is the immutable tag selected for this deployment. Annotated, signed tags are recommended and can be verified with `git verify-tag cognelo-0.5.0` when signing is configured. Production tags must not be moved or reused; every deployment candidate receives a new tag.

The `deployments/` directories are filesystem deployment slots, not GitHub Releases. Each one is a detached Git worktree at an exact tag. The storage symlink is mandatory: uploaded course files and homework artifacts currently live below the repository-level `storage/` path, and without the symlink they would be lost when an old deployment is removed.

Install dependencies, generate Prisma clients, verify, and build as the service account:

Teacher answer PDF exports and optional [student course ZIPs](STUDENT_COURSE_EXPORTS.md) additionally need the API-side Chromium browser and multilingual fonts. Complete the [answer-export runtime setup](ANSWER_EXPORTS.md#runtime-installation) for the service account before enabling downloads; this is separate from the Web Design execution runner. The normal `npm run db:migrate:all` setup includes the default-off student export Course column; no additional environment variables are needed.

The same migration command installs site/course usage-rights fields and the default-off course Confidential watermark (`202611250002_student_export_usage_rights`). Configure site defaults and the teacher-edit policy in Settings → Course exports; terms initially are empty and teacher editing is allowed. Generated PDF attribution uses the course teaching language and the existing API browser/fonts. Original file bytes are preserved.

```bash
sudo -u instance1 /bin/bash -c '
  set -euo pipefail
  cd /srv/cognelo/instance1/deployments/cognelo-0.5.0
  set -a
  . ./.env
  set +a
  npm ci --include=dev
  npm run db:generate
  npm run lint
  npm run typecheck
  NEXT_PUBLIC_API_URL="http://localhost:3001" npm test

  storage_target=$(readlink -f storage)
  test "$storage_target" = /srv/cognelo/instance1/shared/storage
  test ! -e storage.persistent-link
  test ! -e storage.build-empty
  mv storage storage.persistent-link
  restore_storage() {
    mv storage storage.build-empty
    mv storage.persistent-link storage
    rmdir storage.build-empty
  }
  trap restore_storage EXIT
  mkdir storage
  NEXT_PUBLIC_COGNELO_VERSION="0.5.0" npm run build
'
```

`--include=dev` is required even though the loaded environment sets `NODE_ENV=production`: ESLint, TypeScript, Vitest, and other build-time tools are development dependencies. The inline localhost URL applies only to the mocked test process so URL-specific tests remain deterministic; the following build still embeds the production `NEXT_PUBLIC_API_URL` from `.env`. Set `NEXT_PUBLIC_COGNELO_VERSION` to the immutable release version without the `cognelo-` tag prefix. Prisma generation can modify tracked generated clients in the deployment worktree, so relying on Git detection after generation would incorrectly label an exact tagged production build as `-dirty`.

Builds may report the known Turbopack file-tracing warning caused by plugin Prisma clients. A successful build still ends with both the API and web route summaries.

The empty `storage` directory exists only while the build runs. Turbopack's
whole-project tracing can otherwise reject uploaded-file symlinks that resolve
outside the deployment worktree. The exit trap restores the persistent
instance symlink before the command returns and removes the empty directory;
it never copies or changes the shared storage contents. Re-run `readlink -f`
and verify the instance-specific target before migrations.

Apply all core and plugin migrations from the new deployment:

```bash
sudo -u instance1 /bin/bash -c '
  cd /srv/cognelo/instance1/deployments/cognelo-0.5.0 &&
  set -a && . ./.env && set +a &&
  DATABASE_URL="${DATABASE_URL%%\?*}" node ./scripts/db-migrate-all.mjs
'
```

The `cognelo-0.5.0` migration helper incorrectly leaves Prisma-only query parameters in the URL passed to `psql`; the scoped override removes the query string for this migration process without changing `.env`. Newer source revisions normalize those parameters inside the helper, so future tagged releases can return to `npm run db:migrate:all` directly.

Do not run `npm run db:seed` in production. It creates demonstration users, courses, and content.

Point `current` at the tagged deployment:

```bash
sudo ln -sfn /srv/cognelo/instance1/deployments/cognelo-0.5.0 /srv/cognelo/instance1/current
sudo chown -h instance1:instance1 /srv/cognelo/instance1/current
```

## 9. Create the first administrator

Cognelo includes a production bootstrap command that creates the standard roles, registers discovered plugins, creates core activity types, and creates the first administrator. It does not add demo data.

Read the password without storing it in shell history:

```bash
read -rsp "Initial administrator password: " COGNELO_INITIAL_ADMIN_PASSWORD
echo

sudo -u instance1 env \
  COGNELO_ADMIN_EMAIL="contact@cognelo.org" \
  COGNELO_ADMIN_FIRST_NAME="Anis" \
  COGNELO_ADMIN_LAST_NAME="Boubaker" \
  COGNELO_ADMIN_PASSWORD="$COGNELO_INITIAL_ADMIN_PASSWORD" \
  npm --prefix /srv/cognelo/instance1/current run production:bootstrap

unset COGNELO_INITIAL_ADMIN_PASSWORD
```

The bootstrap password must contain at least 12 characters. If the email already exists, the command adds the admin role but deliberately does not reset that account's password.

## 10. Create systemd services

Create `/etc/systemd/system/instance1-api.service`:

```ini
[Unit]
Description=Cognelo instance1 API
After=network-online.target postgresql.service
Wants=network-online.target
Requires=postgresql.service

[Service]
Type=simple
User=instance1
Group=instance1
WorkingDirectory=/srv/cognelo/instance1/current/apps/api
EnvironmentFile=/srv/cognelo/instance1/shared/.env
Environment=NODE_ENV=production
ExecStart=/usr/bin/node /srv/cognelo/instance1/current/node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3101
Restart=on-failure
RestartSec=5
TimeoutStopSec=30
KillSignal=SIGTERM
UMask=0027
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
```

Create `/etc/systemd/system/instance1-web.service`:

```ini
[Unit]
Description=Cognelo instance1 web
After=network-online.target instance1-api.service
Wants=network-online.target

[Service]
Type=simple
User=instance1
Group=instance1
WorkingDirectory=/srv/cognelo/instance1/current/apps/web
EnvironmentFile=/srv/cognelo/instance1/shared/.env
Environment=NODE_ENV=production
ExecStart=/usr/bin/node /srv/cognelo/instance1/current/node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3100
Restart=on-failure
RestartSec=5
TimeoutStopSec=30
KillSignal=SIGTERM
UMask=0027
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
```

Load and start them:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now instance1-api instance1-web
sudo systemctl status instance1-api --no-pager
sudo systemctl status instance1-web --no-pager
```

Verify the private listeners and health endpoint:

```bash
sudo ss -ltnp | grep -E ':(3100|3101)\b'
curl --fail http://127.0.0.1:3101/api/health
curl --head http://127.0.0.1:3100/
```

The health endpoint returns `{"ok":true}` only when the API can query PostgreSQL.

## 11. Configure Apache

Create `/etc/apache2/sites-available/instance1.example.com.conf`:

```apache
<VirtualHost *:80>
    ServerName instance1.example.com

    ProxyRequests Off
    ProxyPreserveHost On
    ProxyTimeout 300

    # The API mapping must appear before the catch-all web mapping.
    ProxyPass        /api/ http://127.0.0.1:3101/api/ retry=0 timeout=300
    ProxyPassReverse /api/ http://127.0.0.1:3101/api/

    ProxyPass        / http://127.0.0.1:3100/ retry=0 timeout=120
    ProxyPassReverse / http://127.0.0.1:3100/

    # Cognelo accepts files up to 25 MiB. Leave room for multipart overhead.
    LimitRequestBody 33554432

    ErrorLog ${APACHE_LOG_DIR}/instance1-cognelo-error.log
    CustomLog ${APACHE_LOG_DIR}/instance1-cognelo-access.log combined
</VirtualHost>
```

Apache's `ProxyPass` and `ProxyPassReverse` behavior is documented in the [Apache reverse proxy guide](https://httpd.apache.org/docs/2.4/howto/reverse_proxy.html). `ProxyRequests Off` is important: Cognelo needs a reverse proxy, never an open forward proxy.

Enable and test the site:

```bash
sudo a2ensite instance1.example.com.conf
sudo apachectl configtest
sudo systemctl reload apache2
curl --head http://instance1.example.com/
curl --fail http://instance1.example.com/api/health
```

## 12. Enable HTTPS

Install Certbot using its current Ubuntu/Apache instructions. The Certbot project currently recommends its snap distribution:

```bash
sudo apt install -y snapd
sudo snap install core
sudo snap refresh core
sudo snap install --classic certbot
sudo ln -s /snap/bin/certbot /usr/local/bin/certbot
sudo certbot --apache -d instance1.example.com
sudo certbot renew --dry-run
```

See the maintained [Certbot Apache instructions](https://certbot.eff.org/instructions?ws=apache&os=snap). Select the redirect-to-HTTPS option when prompted.

After Certbot creates the SSL virtual host, add this header inside its `:443` virtual host if Certbot did not add it:

```apache
Header always set Strict-Transport-Security "max-age=31536000"
```

Do not add `includeSubDomains` until every subdomain of `cognelo.org` is HTTPS-ready.

Recheck:

```bash
sudo apachectl configtest
sudo systemctl reload apache2
curl --fail https://instance1.example.com/api/health
```

## 13. First login and plugin activation

1. Open `https://instance1.example.com/login`.
2. Sign in with the bootstrap administrator.
3. Open **Settings → Plugins**.
4. Activate and enable only plugins without an external execution dependency at this stage.
5. Keep execution-backed plugins disabled until Section 14 is complete and their **Settings → Runners** capability check passes.
6. Leave SageMath disabled until a compatible service is deployed.
7. If the bootstrap credential was communicated to another operator, rotate it with the password-change form under **Settings → Profile**.

## 14. Deploy Judge0 and the Playwright runner

This section is required when the corresponding plugins are enabled:

| Dependency                | Cognelo feature                             | Required application setting                    |
| ------------------------- | ------------------------------------------- | ----------------------------------------------- |
| Judge0                    | Coding exercises                            | **Settings → Runners → Judge0**                  |
| Cognelo Playwright runner | Web-design coding exercises and screenshots | **Settings → Runners → Web Design runner**       |
| SageMath runner           | Future symbolic-math/linear-algebra plugins | **Settings → Runners → SageMath runner** (future) |

MCQ, Parsons problems, tests composed only of those activities, and ordinary course materials do not use either service.

Judge0 workers execute learner programs in privileged containers; its API container is unprivileged and accepts queued work only. The Playwright runner executes teacher-authored test code against learner-authored HTML, CSS, and JavaScript in Chromium. Treat the whole sandbox machine as disposable and untrusted: give it no Cognelo database credentials, JWT secret, deploy key for the application host, mounted application storage, or access to PostgreSQL. The reference setup uses a dedicated Ubuntu VM and a separate Compose project for each Cognelo instance.

The `judge0-db` PostgreSQL container is Judge0's own private implementation dependency, not Cognelo's application database. Keeping Cognelo PostgreSQL on the application host and Judge0's official DB/Redis pair inside the disposable sandbox stack avoids exposing either database across hosts.

The checked-in production files are:

- `infra/production/sandbox.compose.yml` — Judge0, its private PostgreSQL/Redis dependencies, and the web-design runner;
- `infra/production/judge0.conf.example` — restricted Judge0 defaults matching Cognelo's requests;
- `infra/production/judge0-hardened.Dockerfile` — required startup wrapper for both Judge0 API and workers;
- `infra/judge0/configure-languages.sql` — idempotent C/C++ system-library configuration applied before Judge0 workers start;
- `infra/production/web-design-runner.Dockerfile` — a non-root runner image using the repository's exact Playwright version.

The root `docker-compose.yml` remains development-only and must not be used here.

### 14.1 Prepare the sandbox host

The commands below run on the dedicated sandbox host. Judge0 CE `1.13.1` officially recommends **Ubuntu Server 22.04** and a legacy cgroup hierarchy; do not substitute Ubuntu 24.04 for this VM without first validating real submissions against a supported newer Judge0 release. The application host may use a newer supported Ubuntu LTS. The requirement and exact kernel flag are in the [Judge0 1.13.1 deployment notes](https://github.com/judge0/judge0/releases/tag/v1.13.1#deployment-procedure).

A practical starting size for a small installation is 4 vCPU, 8 GB RAM, 40 GB SSD, and no swap-backed overcommit for execution workloads. The supplied configuration starts two Judge0 workers and limits the Playwright runner to 2 vCPU/2 GB. Monitor queue latency, memory, and disk before raising `COUNT` or running more instances.

Install only the tools needed there:

```bash
sudo apt update
sudo apt full-upgrade -y
sudo apt install -y ca-certificates curl git openssl ufw wireguard
```

Preserve any existing kernel arguments and add `systemd.unified_cgroup_hierarchy=0` inside `GRUB_CMDLINE_LINUX` in `/etc/default/grub`:

```text
GRUB_CMDLINE_LINUX="systemd.unified_cgroup_hierarchy=0"
```

If `GRUB_CMDLINE_LINUX` already contains values, append the new value inside the same quotes rather than replacing them. Apply the change and reboot the dedicated VM:

```bash
sudo nano /etc/default/grub
sudo update-grub
sudo reboot
```

After reconnecting, confirm the host is 22.04 and that cgroup v1 controllers are mounted. Do not continue if only a single `cgroup2` mount is present:

```bash
. /etc/os-release
echo "$PRETTY_NAME"
mount | grep -E 'type cgroup( |2 )'
```

Install Docker Engine and the Compose plugin from Docker's Ubuntu repository:

```bash
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
  -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker version
sudo docker compose version
```

This follows Docker's maintained [Ubuntu installation procedure](https://docs.docker.com/engine/install/ubuntu/). Do not enable UFW yet; Section 14.6 adds WireGuard and applies the complete sandbox firewall policy before the execution APIs are made reachable.

Create a system account and directories for the first instance:

```bash
sudo useradd --system --create-home \
  --home-dir /srv/cognelo-sandboxes/instance1 \
  --shell /usr/sbin/nologin \
  cognelo-sandbox-instance1

sudo install -d -m 0750 \
  -o cognelo-sandbox-instance1 -g cognelo-sandbox-instance1 \
  /srv/cognelo-sandboxes/instance1/repository \
  /srv/cognelo-sandboxes/instance1/deployments \
  /srv/cognelo-sandboxes/instance1/runtime
```

### 14.2 Check out the same application tag

The runner source and its Playwright dependency belong to the Cognelo tag being deployed. Clone the complete repository and check out that same immutable tag; the example continues to use `cognelo-0.5.0`:

```bash
sudo -u cognelo-sandbox-instance1 git clone \
  https://github.com/AnisBoubaker/cognelo.git \
  /srv/cognelo-sandboxes/instance1/repository/source

sudo -u cognelo-sandbox-instance1 git \
  -C /srv/cognelo-sandboxes/instance1/repository/source \
  fetch --prune --tags
sudo -u cognelo-sandbox-instance1 git \
  -C /srv/cognelo-sandboxes/instance1/repository/source \
  rev-parse --verify 'refs/tags/cognelo-0.5.0^{commit}'
sudo -u cognelo-sandbox-instance1 git \
  -C /srv/cognelo-sandboxes/instance1/repository/source \
  worktree add --detach \
  /srv/cognelo-sandboxes/instance1/deployments/cognelo-0.5.0 \
  refs/tags/cognelo-0.5.0
```

Copy the versioned runtime templates into the instance's persistent runtime directory:

```bash
sudo install -m 0644 \
  /srv/cognelo-sandboxes/instance1/deployments/cognelo-0.5.0/infra/production/sandbox.compose.yml \
  /srv/cognelo-sandboxes/instance1/runtime/sandbox.compose.yml

sudo install -m 0644 \
  /srv/cognelo-sandboxes/instance1/deployments/cognelo-0.5.0/infra/judge0/configure-languages.sql \
  /srv/cognelo-sandboxes/instance1/runtime/configure-languages.sql

sudo install -m 0640 \
  /srv/cognelo-sandboxes/instance1/deployments/cognelo-0.5.0/infra/production/judge0.conf.example \
  /srv/cognelo-sandboxes/instance1/runtime/judge0.conf
sudo chown root:999 /srv/cognelo-sandboxes/instance1/runtime/judge0.conf
```

The numeric group is intentional: the pinned `judge0/judge0:1.13.1` image runs
as GID `999` and its startup script must read the bind-mounted configuration.
Mode `0600 root:root` makes the container silently fall back to localhost
database and Redis defaults. Keep the parent runtime directory mode `0750` so
host processes in an unrelated group numbered `999` cannot traverse to it.

### 14.3 Configure Judge0 secrets and limits

Generate four independent values. Copy each output directly to its matching `REPLACE_*` entry in `runtime/judge0.conf`:

```bash
openssl rand -hex 32  # AUTHN_TOKEN; also saved in Settings → Runners → Judge0
openssl rand -hex 32  # REDIS_PASSWORD
openssl rand -hex 32  # POSTGRES_PASSWORD
openssl rand -hex 64  # SECRET_KEY_BASE

sudo nano /srv/cognelo-sandboxes/instance1/runtime/judge0.conf
sudo grep -n 'REPLACE_' /srv/cognelo-sandboxes/instance1/runtime/judge0.conf
```

The final `grep` must print nothing. In Cognelo, open **Settings → Runners → Judge0** and save base URL `http://10.80.0.2:2358`, authentication header `X-Auth-Token`, the same `AUTHN_TOKEN`, and disabled per-process/thread fallback so the production worker uses cgroup accounting. Save the Web Design runner at `http://10.80.0.2:3456` with its dedicated `Authorization: Bearer <credential>` authentication from section 14.5. Validate each card's capability test in isolated preprod before activating the dependent plugin; production validation stays read-only. Cognelo encrypts the Judge0 token in PostgreSQL with the instance credential key; it is not stored in the application `.env` or returned to the browser.

The supplied Judge0 configuration disables synchronous execution (`ENABLE_WAIT_RESULT=false`): Cognelo submits with `wait=false` and polls the result from the privileged worker. Student execution defaults remain 5 CPU seconds, 10 wall seconds, 128,000 KiB memory, and a 1 MiB file ceiling. Judge0 uses the separate maximums during compilation: 15 CPU seconds, 30 wall seconds, 256,000 KiB memory, and 16 MiB files. These allow ordinary Go/Rust binaries and TypeScript compilation without raising default student output limits. Workers use a private cgroup namespace so independent instances cannot collide on submission-derived box IDs. It permits the explicit per-process/thread fallback for supported development environments, and disables submission networking, callbacks, command-line arguments, compiler options and batch requests. `ENABLE_ADDITIONAL_FILES=true` admits only Cognelo-built bounded project archives through the authenticated service; the maintained image includes `/usr/bin/unzip`, and build/run wrappers are generated by Cognelo. Review these limits when Cognelo's execution contract changes. Judge0's complete option reference is its [versioned configuration file](https://github.com/judge0/judge0/blob/v1.13.1/judge0.conf).

### 14.4 Build the pinned execution images

Build the required Judge0 wrapper from the selected Cognelo release. It forces queued execution, suppresses credential-bearing startup output, makes the cron environment file mode `0600`, and removes unused global npm. The API drops all capabilities and forbids privilege escalation; cron starts only in workers. The build fails if upstream scripts no longer match the expected layout. The base still contains legacy dependencies with unresolved advisories; keep the dedicated-host, restricted-network, and blocked-egress boundaries below, and evaluate upstream replacements separately.

```bash
cd /srv/cognelo-sandboxes/instance1/deployments/cognelo-0.5.0
sudo docker build \
  --file infra/production/judge0-hardened.Dockerfile \
  --build-arg JUDGE0_BASE_IMAGE=judge0/judge0:1.13.1 \
  --tag cognelo/judge0-hardened:cognelo-0.5.0 \
  .
sudo docker image inspect cognelo/judge0-hardened:cognelo-0.5.0 --format '{{.Id}}'
```

The repository currently depends on `@playwright/test` `1.64.1`, so the production Dockerfile deliberately uses `mcr.microsoft.com/playwright:v1.64.1-noble`. Playwright requires the image and package versions to match; update both in source and test them together rather than changing only the container tag. See [Playwright's Docker version guidance](https://playwright.dev/docs/docker#image-tags).

Build a local immutable image from the selected Cognelo tag:

```bash
cd /srv/cognelo-sandboxes/instance1/deployments/cognelo-0.5.0
sudo docker build \
  --file infra/production/web-design-runner.Dockerfile \
  --tag cognelo/web-design-runner:cognelo-0.5.0 \
  .
sudo docker image inspect cognelo/web-design-runner:cognelo-0.5.0 \
  --format '{{.Id}}'
```

Install the checked-in seccomp profile (based on Playwright 1.64.1, with `chroot` permitted for Chromium’s inner user-namespace sandbox even when outer container capabilities are dropped) and record its checksum:

```bash
sudo cp infra/production/playwright-seccomp.json \
  /srv/cognelo-sandboxes/instance1/runtime/seccomp_profile.json
sudo chmod 0644 /srv/cognelo-sandboxes/instance1/runtime/seccomp_profile.json
sha256sum /srv/cognelo-sandboxes/instance1/runtime/seccomp_profile.json
```

Microsoft's image includes browser binaries and system dependencies but not the Node package. The Cognelo build removes unused Firefox/WebKit, bad GStreamer plugins, and global npm, and launches Node directly. The Cognelo image adds the locked runner package, switches to `pwuser`, and starts only the runner. The Compose service adds the Chromium seccomp profile, drops Linux capabilities, makes the root filesystem read-only, gives Chromium bounded temporary storage, and applies CPU, memory, and PID limits. The official image alone is not a complete security boundary for untrusted content; the dedicated host and blocked outbound network are also required. See [Playwright's Docker security notes](https://playwright.dev/docs/docker#run-the-image).

### 14.5 Configure the sandbox stack

Create `/srv/cognelo-sandboxes/instance1/runtime/.env`:

```dotenv
COMPOSE_PROJECT_NAME=instance1-sandbox
SANDBOX_BIND_ADDRESS=10.80.0.2
JUDGE0_PORT=2358
WEB_DESIGN_RUNNER_PORT=3456
WEB_DESIGN_RUNNER_TOKEN=
SANDBOX_DOCKER_SUBNET=172.30.0.0/24
JUDGE0_SERVER_CONTAINER_IP=172.30.0.10
WEB_DESIGN_RUNNER_CONTAINER_IP=172.30.0.11
JUDGE0_IMAGE=cognelo/judge0-hardened:cognelo-0.5.0
WEB_DESIGN_RUNNER_IMAGE=cognelo/web-design-runner:cognelo-0.5.0
PLAYWRIGHT_SECCOMP_PROFILE=/srv/cognelo-sandboxes/instance1/runtime/seccomp_profile.json
```

Generate a dedicated runner credential with `openssl rand -hex 32` and fill `WEB_DESIGN_RUNNER_TOKEN` in this private runtime file. Do not reuse the JWT, database, or Judge0 credential. Set **Settings → Runners → Web Design** to authentication header `Authorization` and token `Bearer <generated credential>`. Health checks below require the same `WEB_DESIGN_RUNNER_TOKEN` in the operator shell. The service refuses startup without it, and every endpoint rejects missing or invalid credentials.

Set restrictive permissions, validate the resolved Compose model, and pull the pinned upstream images:

```bash
sudo chmod 0600 /srv/cognelo-sandboxes/instance1/runtime/.env
cd /srv/cognelo-sandboxes/instance1/runtime

sudo docker compose --env-file .env -f sandbox.compose.yml config --quiet
sudo docker compose --env-file .env -f sandbox.compose.yml \
  pull judge0-language-config judge0-db judge0-redis
```

The wrapper base `judge0/judge0:1.13.1`, `postgres:16.15-bookworm`, `redis:7.2.16-bookworm`, and the Playwright base image are pinned rather than `latest`. For even stricter supply-chain control, replace each tag with the image digest printed by `docker image inspect --format '{{index .RepoDigests 0}}' IMAGE` after the first approved pull.

The hardened API also applies its embedded copy of this SQL after every upstream seed and before listening, because seeding can reset compiler commands on existing volumes. Rebuild the wrapper whenever this SQL changes. The one-shot `judge0-language-config` service waits for Judge0's language table, enables built-in project language 89 (excluded from the language picker), and idempotently appends `-pthread -lm -ldl -lrt` to every active C and C++ compile command. These are the ordinary math and POSIX system libraries expected in programming courses; the compiler driver already links the C or C++ standard library. Judge0 submission-controlled compiler options remain disabled. Workers depend on successful completion of this service, so a missing runtime or failed configuration stops code execution instead of silently accepting a partially configured sandbox.

The Compose network remains internal and has no direct port publishing. Section
14.6 creates host socket proxies that listen only on the selected sandbox bind
address and forward to these fixed internal addresses. This preserves the
runner's no-outbound-network boundary and avoids Docker Engine 29 silently
discarding port mappings for services attached only to an internal network.

### 14.6 Create the WireGuard point-to-point network

WireGuard gives the two VPSs stable private addresses over their fixed public IPs. The application VPS initiates the tunnel to the sandbox VPS. Judge0 and Playwright bind only to the sandbox WireGuard address, and the sandbox firewall admits those ports only from the application WireGuard address.

Ubuntu documents `wg-quick@INTERFACE` as the systemd-managed mechanism for bringing a permanent WireGuard interface back after reboot: [Ubuntu WireGuard common tasks](https://ubuntu.com/server/docs/how-to/wireguard-vpn/common-tasks/) and [site-to-site configuration](https://documentation.ubuntu.com/server/how-to/wireguard-vpn/site-to-site/).

Install WireGuard on the **application host**; it was installed on the sandbox host in Section 14.1:

```bash
sudo apt update
sudo apt install -y wireguard
```

On **each host**, generate an independent private key and print only its derived public key for exchange:

```bash
sudo install -d -m 0700 /etc/wireguard
sudo sh -c 'umask 077; wg genkey > /etc/wireguard/private.key'
sudo sh -c 'wg pubkey < /etc/wireguard/private.key'
```

Record which public key belongs to which host. Never copy either `private.key` off its host or include it in documentation, backups without encryption, shell history, or support messages.

Create `/etc/wireguard/wg0.conf` on the **application host**:

```ini
[Interface]
Address = 10.80.0.1/30
PostUp = wg set %i private-key /etc/wireguard/private.key

[Peer]
PublicKey = SANDBOX_WIREGUARD_PUBLIC_KEY
AllowedIPs = 10.80.0.2/32
Endpoint = SANDBOX_PUBLIC_IPV4:51820
PersistentKeepalive = 25
```

Create `/etc/wireguard/wg0.conf` on the **sandbox host**:

```ini
[Interface]
Address = 10.80.0.2/30
ListenPort = 51820
PostUp = wg set %i private-key /etc/wireguard/private.key

[Peer]
PublicKey = APPLICATION_WIREGUARD_PUBLIC_KEY
AllowedIPs = 10.80.0.1/32
```

Protect both configuration files:

```bash
sudo chmod 0600 /etc/wireguard/wg0.conf /etc/wireguard/private.key
```

Configure the **sandbox host** firewall. Replace `APPLICATION_PUBLIC_IPV4` and `ADMIN_CIDR` before running these commands. `ADMIN_CIDR` should be the smallest stable source range from which administrators connect; do not lock out the current SSH session before validating it:

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from ADMIN_CIDR to any port 22 proto tcp
sudo ufw allow from APPLICATION_PUBLIC_IPV4 to any port 51820 proto udp
sudo ufw allow in on wg0 from 10.80.0.1 to 10.80.0.2 port 2358 proto tcp
sudo ufw allow in on wg0 from 10.80.0.1 to 10.80.0.2 port 3456 proto tcp
sudo ufw enable
sudo ufw status verbose
```

Do not add public-interface rules for `2358` or `3456`. The host socket proxies
below bind specifically to `10.80.0.2`; firewall rules are defense in depth,
not a substitute for interface-specific binding.

Enable WireGuard first on the sandbox host and then on the application host:

```bash
sudo systemctl enable --now wg-quick@wg0
sudo systemctl status wg-quick@wg0 --no-pager
sudo wg show wg0
```

Keep the Compose network internal and expose only its two fixed service
addresses through systemd socket proxies. Create
`/etc/systemd/system/instance1-sandbox-judge0.socket`:

```ini
[Unit]
Requires=wg-quick@wg0.service
After=wg-quick@wg0.service

[Socket]
ListenStream=10.80.0.2:2358
NoDelay=true

[Install]
WantedBy=sockets.target
```

Create `/etc/systemd/system/instance1-sandbox-judge0.service`:

```ini
[Unit]
Requires=docker.service
After=docker.service

[Service]
ExecStart=/lib/systemd/systemd-socket-proxyd 172.30.0.10:2358
DynamicUser=yes
NoNewPrivileges=yes
PrivateTmp=yes
ProtectHome=yes
ProtectSystem=strict
```

Create the matching runner units with the same hardening:

```ini
# /etc/systemd/system/instance1-sandbox-runner.socket
[Unit]
Requires=wg-quick@wg0.service
After=wg-quick@wg0.service

[Socket]
ListenStream=10.80.0.2:3456
NoDelay=true

[Install]
WantedBy=sockets.target
```

```ini
# /etc/systemd/system/instance1-sandbox-runner.service
[Unit]
Requires=docker.service
After=docker.service

[Service]
ExecStart=/lib/systemd/systemd-socket-proxyd 172.30.0.11:3456
DynamicUser=yes
NoNewPrivileges=yes
PrivateTmp=yes
ProtectHome=yes
ProtectSystem=strict
```

Enable the sockets; their proxy services start automatically on the first
connection:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now \
  instance1-sandbox-judge0.socket \
  instance1-sandbox-runner.socket
sudo ss -ltnp | grep -E '10\.80\.0\.2:(2358|3456)\b'
```

From the application host, verify that the peer has completed an authenticated handshake:

```bash
sudo wg show wg0
```

`PersistentKeepalive` should produce a recent handshake within approximately 25 seconds even before the sandbox services start. If it does not, verify both public keys, `AllowedIPs`, the sandbox endpoint address, UDP `51820`, and the sandbox UFW rule. Section 14.7 verifies actual TCP service traffic after the containers start.

Make the Cognelo API start after WireGuard without making the whole application unavailable when the sandbox is down. Create `/etc/systemd/system/instance1-api.service.d/sandbox.conf` on the application host:

```ini
[Unit]
After=wg-quick@wg0.service
Wants=wg-quick@wg0.service
```

`Wants`, rather than `Requires`, is intentional: MCQ, Parsons, content, administration, and other non-sandbox features should still start if the sandbox VPS is temporarily unavailable.

```bash
sudo systemctl daemon-reload
sudo systemctl restart instance1-api
```

#### Firewall-only exception

WireGuard remains the production reference because Judge0 uses authenticated
plain HTTP and the tunnel encrypts learner code, results, and the API token in
transit. An operator may explicitly accept that risk when both VPSs have fixed
public IPv4 addresses and use a firewall-only connection instead:

1. Skip the WireGuard packages, keys, interfaces, and API systemd drop-in.
2. In the two socket units above, omit the `Requires`/`After` lines for
   `wg-quick@wg0` and set `ListenStream` to
   `SANDBOX_PUBLIC_IPV4:2358` and `SANDBOX_PUBLIC_IPV4:3456`.
3. Keep UFW's incoming default at `deny`; allow those ports only from
   `APPLICATION_PUBLIC_IPV4`:

   ```bash
   sudo ufw allow from APPLICATION_PUBLIC_IPV4 \
     to SANDBOX_PUBLIC_IPV4 port 2358 proto tcp
   sudo ufw allow from APPLICATION_PUBLIC_IPV4 \
     to SANDBOX_PUBLIC_IPV4 port 3456 proto tcp
   ```

4. In every consuming instance, save the public restricted URLs under **Settings → Runners**: `http://SANDBOX_PUBLIC_IPV4:2358` for Judge0 and `http://SANDBOX_PUBLIC_IPV4:3456` for Web Design. Retain both services’ dedicated authentication headers/tokens and run both capability tests.

The listeners are host systemd sockets, so these connections pass through
UFW's input policy; no Docker port is published. Verify from the application
host that both ports work, and from a non-allowlisted source that both time out.
Never add an unrestricted public rule for either port.

#### Forward-only SSH alternative

A dedicated application-host SSH service may provide encrypted transport to the sandbox container addresses without publishing new runner ports. Bind forwarded listeners only to application loopback and configure Cognelo with those loopback URLs plus the dedicated runner credentials. Keep the private key on the application host, pin the sandbox host key, and never forward an SSH agent.

Use a dedicated sandbox account and key restricted to the application source address and exact runner destinations. Its SSH configuration must allow only local TCP forwarding (`AllowTcpForwarding local` and explicit `PermitOpen` entries), forbid remote and Unix-socket forwarding (`PermitListen none`, `AllowStreamLocalForwarding no`), and disable shell/subsystem sessions (`MaxSessions 0`), PTYs, passwords, agent forwarding, and X11. See the [OpenSSH forwarding controls](https://man.openbsd.org/sshd_config#AllowTcpForwarding) and [key restrictions](https://man.openbsd.org/sshd.8#AUTHORIZED_KEYS_FILE_FORMAT).

Run the tunnel under an unprivileged service account with strict host-key checking, `ExitOnForwardFailure`, keepalives, and restart recovery. The API should order itself after and want that service without requiring it; an execution outage must not stop unrelated application features. Validate authenticated execution through the forwarded listeners in isolated preprod; production checks verify tunnel/service health, access restrictions, and absence of public runner listeners without synthetic execution workloads. Retain actual keys, units, and network inventory in private operator records.

### 14.7 Run end-to-end sandbox smoke tests in isolated preprod

Run the execution requests in this section only against an isolated preprod sandbox. Stack startup and read-only health commands also apply to an authorized production deployment, but production must not receive synthetic execution/browser workloads unless the user explicitly requests production browser testing for that scope.

On the sandbox host, start Judge0's data services first, inspect them, and then start the complete stack:

```bash
cd /srv/cognelo-sandboxes/instance1/runtime
sudo docker compose --env-file .env -f sandbox.compose.yml \
  up -d judge0-db judge0-redis
sudo docker compose --env-file .env -f sandbox.compose.yml ps
sudo docker compose --env-file .env -f sandbox.compose.yml \
  logs --tail=100 judge0-db judge0-redis

sudo docker compose --env-file .env -f sandbox.compose.yml up -d
sudo docker compose --env-file .env -f sandbox.compose.yml ps
sudo docker compose --env-file .env -f sandbox.compose.yml \
  ps -a judge0-language-config
sudo docker compose --env-file .env -f sandbox.compose.yml logs --tail=200
SANDBOX_LISTENER_ADDRESS=10.80.0.2 # or the accepted firewall-only public IPv4
sudo ss -ltnp | grep -E "${SANDBOX_LISTENER_ADDRESS}:(2358|3456)\\b"
curl --fail -H "Authorization: Bearer ${WEB_DESIGN_RUNNER_TOKEN}" "http://${SANDBOX_LISTENER_ADDRESS}:3456/health"
```

`judge0-language-config` must report `Exited (0)`, and its log must list the active C/C++ compile commands with exactly one occurrence of each required flag. Do not start Cognelo coding-exercise traffic if that service failed or if the workers did not start.

Both socket listeners must show only the selected private address (or the
explicitly accepted firewall-only public address), never `0.0.0.0` or `[::]`.
The Compose network is marked `internal`, so neither learner code nor Chromium
can make outbound requests. Consequently, web-design exercises must include
required HTML, CSS, JavaScript, and other assets rather than loading them from
CDNs.

On the application host, verify an actual Judge0 compilation/execution over
the selected restricted path (WireGuard in the reference topology or the
public listener in the firewall-only exception). This example discovers the
installed Python 3 language ID instead of hard-coding one:

```bash
sudo apt install -y jq
read -rsp "Judge0 AUTHN_TOKEN: " JUDGE0_SMOKE_TOKEN
echo

judge0_wait() {
  local job_token="$1" job_result job_status attempt
  [[ "$job_token" =~ ^[a-zA-Z0-9_-]{1,128}$ ]] || return 1
  for attempt in $(seq 1 90); do
    job_result=$(curl --fail --silent --show-error --max-time 10 \
      --header "X-Auth-Token: ${JUDGE0_SMOKE_TOKEN}" \
      "http://10.80.0.2:2358/submissions/${job_token}?base64_encoded=false") || return 1
    job_status=$(jq -er '.status.id' <<<"$job_result") || return 1
    if (( job_status >= 3 && job_status <= 14 )); then
      jq . <<<"$job_result"
      return 0
    fi
    (( job_status == 1 || job_status == 2 )) || return 1
    sleep 1
  done
  return 1
}

PYTHON_LANGUAGE_ID=$(
  curl --fail --silent --show-error \
    --header "X-Auth-Token: ${JUDGE0_SMOKE_TOKEN}" \
    http://10.80.0.2:2358/languages \
  | jq -r '[.[] | select(.name | startswith("Python (3"))][0].id'
)
test -n "${PYTHON_LANGUAGE_ID}" && test "${PYTHON_LANGUAGE_ID}" != "null"

JUDGE0_SMOKE_JOB=$(
curl --fail --silent --show-error \
  --request POST \
  --header "Content-Type: application/json" \
  --header "X-Auth-Token: ${JUDGE0_SMOKE_TOKEN}" \
  --data "{\"language_id\":${PYTHON_LANGUAGE_ID},\"source_code\":\"print(2 + 3)\",\"expected_output\":\"5\"}" \
  'http://10.80.0.2:2358/submissions?base64_encoded=false&wait=false' \
  | jq -er '.token'
)
judge0_wait "$JUDGE0_SMOKE_JOB"
```

The result must have status `Accepted` and stdout `5`. Then verify the complete C/C++ system-library configuration with a C program that uses all four configured libraries:

```bash
C_LANGUAGE_ID=$(
  curl --fail --silent --show-error \
    --header "X-Auth-Token: ${JUDGE0_SMOKE_TOKEN}" \
    http://10.80.0.2:2358/languages \
  | jq -r '[.[] | select(.name | startswith("C ("))][0].id'
)
test -n "${C_LANGUAGE_ID}" && test "${C_LANGUAGE_ID}" != "null"

tee /tmp/cognelo-judge0-c-smoke.c >/dev/null <<'C'
#include <dlfcn.h>
#include <math.h>
#include <pthread.h>
#include <stdio.h>
#include <time.h>

static void *noop(void *argument) {
  return argument;
}

int main(void) {
  pthread_t thread;
  struct timespec now;
  void *self = dlopen(NULL, RTLD_LAZY);

  if (self == NULL || clock_gettime(CLOCK_MONOTONIC, &now) != 0 ||
      pthread_create(&thread, NULL, noop, NULL) != 0) {
    return 1;
  }

  pthread_join(thread, NULL);
  dlclose(self);
  printf("%.3f\n", sqrt(4.0));
  return 0;
}
C

jq -n \
  --argjson language_id "${C_LANGUAGE_ID}" \
  --rawfile source_code /tmp/cognelo-judge0-c-smoke.c \
  '{language_id: $language_id, source_code: $source_code, expected_output: "2.000\n"}' \
  >/tmp/cognelo-judge0-c-smoke.json

JUDGE0_SMOKE_JOB=$(
curl --fail --silent --show-error \
  --request POST \
  --header "Content-Type: application/json" \
  --header "X-Auth-Token: ${JUDGE0_SMOKE_TOKEN}" \
  --data-binary @/tmp/cognelo-judge0-c-smoke.json \
  'http://10.80.0.2:2358/submissions?base64_encoded=false&wait=false' \
  | jq -er '.token'
)
judge0_wait "$JUDGE0_SMOKE_JOB"

rm /tmp/cognelo-judge0-c-smoke.c /tmp/cognelo-judge0-c-smoke.json
unset C_LANGUAGE_ID JUDGE0_SMOKE_TOKEN PYTHON_LANGUAGE_ID JUDGE0_SMOKE_JOB
unset -f judge0_wait
```

The C result must have status `Accepted` and stdout `2.000`. Next, create a Playwright request without putting difficult JSON quoting on the command line:

```bash
tee /tmp/cognelo-runner-smoke.json >/dev/null <<'JSON'
{
  "files": [
    {
      "path": "index.html",
      "language": "html",
      "starterCode": "<main><h1 id=\"title\">Hello</h1></main>"
    }
  ],
  "tests": [
    {
      "id": "heading",
      "name": "Heading is rendered",
      "testCode": "await expect(page.locator('#title')).toHaveText('Hello');",
      "weight": 1
    }
  ],
  "timeoutMs": 5000
}
JSON

curl --fail --silent --show-error \
  --header 'Content-Type: application/json' \
  --data-binary @/tmp/cognelo-runner-smoke.json \
  http://10.80.0.2:3456/run \
  | jq
rm /tmp/cognelo-runner-smoke.json
```

The runner result must report `status: "completed"`, `score: 1`, and `maxScore: 1`. Finally:

1. restart the sandbox host and application host separately;
2. confirm the Compose stack and both `wg-quick@wg0` units return automatically,
   or, for the firewall-only exception, confirm both socket units return and
   the non-allowlisted reachability tests still time out;
3. activate the required plugins under **Settings → Plugins**;
4. submit one small coding exercise and one web-design exercise through the Cognelo UI;
5. confirm both results reach the gradebook.

### 14.8 Same-host fallback

For a small non-production installation with only one Ubuntu server, the same
Compose project can run there with both systemd socket proxies listening on
`127.0.0.1`; omit WireGuard and use loopback URLs in Cognelo's `.env`. This is
operationally simpler, but Judge0's worker containers are
privileged. A container escape or kernel vulnerability would then place
Cognelo, PostgreSQL, uploaded files, and every co-located instance in the same
failure domain. The two-VPS deployment is therefore the production reference,
not merely a performance optimization.

## 15. Add another Cognelo instance

Repeat Sections 3–14 with a new inventory row. In particular:

1. Add the new DNS record.
2. Create a new Unix service account and `/srv/cognelo/INSTANCE` tree.
3. Create a new PostgreSQL role and database.
4. Generate a new database password and JWT secret.
5. choose unused localhost web/API ports;
6. build the tagged deployment with that instance's own `NEXT_PUBLIC_API_URL`;
7. create separate systemd service files;
8. create a separate Apache virtual host and certificate;
9. create a separate administrator;
10. verify that the storage symlink points to that instance's own shared storage;
11. create a separate sandbox Compose project, Judge0 database volume, and Judge0 token;
12. assign an unused WireGuard interface/subnet and unused Judge0 and runner ports.

For example, keep `instance1` on Judge0 `2358` and runner `3456`, then use `2359` and `3457` for `instance2`. Its sandbox `runtime/.env` contains:

```dotenv
COMPOSE_PROJECT_NAME=instance2-sandbox
SANDBOX_BIND_ADDRESS=10.80.0.6
JUDGE0_PORT=2359
WEB_DESIGN_RUNNER_PORT=3457
SANDBOX_DOCKER_SUBNET=172.30.1.0/24
JUDGE0_SERVER_CONTAINER_IP=172.30.1.10
WEB_DESIGN_RUNNER_CONTAINER_IP=172.30.1.11
JUDGE0_IMAGE=cognelo/judge0-hardened:cognelo-0.5.0
WEB_DESIGN_RUNNER_IMAGE=cognelo/web-design-runner:cognelo-0.5.0
PLAYWRIGHT_SECCOMP_PROFILE=/srv/cognelo-sandboxes/instance2/runtime/seccomp_profile.json
```

Use a separate WireGuard interface such as `wg1` with application address `10.80.0.5/30`, sandbox address `10.80.0.6/30`, and sandbox UDP port `51821`. Extend the sandbox firewall with only that peer and those instance-specific service ports. In that instance's **Settings → Runners**, save `http://10.80.0.6:2359` for Judge0 and `http://10.80.0.6:3457` for Web Design, then run both capability tests.

Separate sandbox projects remain the default because they avoid cross-instance
database, token, queue, capacity, upgrade, and lifecycle coupling. The same
locally built runner image may be reused without further validation only when
both instances run the exact same Cognelo tag.

Instances on the same application server and under the same operator trust
boundary may intentionally share one Judge0/runner stack. In that exception,
both application environments use the same two URLs, Judge0 token, queue, and
failure domain. Before mixing Cognelo tags, confirm that the runner source and
request contract are compatible and run both end-to-end smoke tests from the
application host. A later sandbox upgrade must be tested against every
consuming instance.

Useful collision checks:

```bash
sudo ss -ltnp
sudo -u postgres psql -c '\l'
sudo -u postgres psql -c '\du'
systemctl list-units 'cognelo-*'
sudo apachectl -S
sudo docker ps --format 'table {{.Names}}\t{{.Ports}}'
```

Multiple instances may share the application host's PostgreSQL service and
Apache process and may use the same dedicated sandbox VM, but they do not share
databases, files, sessions, service accounts, or Node processes. By default,
they also use separate Compose projects, Judge0 state, WireGuard subnets, and
keys. The explicitly accepted shared-stack exception above shares only the
Judge0/runner stack, its token, queue, capacity, upgrade schedule, and failure
domain.

## 16. Backups

Back up both PostgreSQL and `shared/storage`. A database-only backup is incomplete because uploaded bytes live on disk.

Rich-text images live below `shared/storage/media` by default. Their database references and content-addressed blob files are one recovery unit; course copies and activity versions do not contain duplicate bytes. Do not expose this directory as an Apache static alias because `/api/media-assets/<id>/content` enforces user and assignment authorization.

Example manual backup:

```bash
sudo install -d -m 0700 /var/backups/cognelo/instance1

sudo -u postgres pg_dump \
  --format=custom \
  --file=/var/backups/cognelo/instance1/database-$(date +%F-%H%M%S).dump \
  cognelo_instance1

sudo tar -C /srv/cognelo/instance1/shared \
  -czf /var/backups/cognelo/instance1/storage-$(date +%F-%H%M%S).tar.gz \
  storage
```

Copy backups to encrypted off-host storage, define retention, and test restores regularly. For a strict point-in-time pair, briefly stop the API while taking both backups:

```bash
sudo systemctl stop instance1-api
# Run pg_dump and the storage archive.
sudo systemctl start instance1-api
```

Run rich-text media garbage collection daily as the instance account. Inspect a dry run before enabling deletion:

```bash
sudo -u instance1 /bin/bash -c '
  cd /srv/cognelo/instance1/current
  npm run media:gc
'
```

Create `/etc/systemd/system/instance1-media-gc.service`:

```ini
[Unit]
Description=Cognelo instance1 rich-text media garbage collection
After=postgresql.service

[Service]
Type=oneshot
User=instance1
Group=instance1
WorkingDirectory=/srv/cognelo/instance1/current
EnvironmentFile=/srv/cognelo/instance1/shared/.env
ExecStart=/usr/bin/npm run media:gc:delete
```

Create `/etc/systemd/system/instance1-media-gc.timer`:

```ini
[Unit]
Description=Run Cognelo instance1 rich-text media garbage collection daily

[Timer]
OnCalendar=daily
Persistent=true
RandomizedDelaySec=30m

[Install]
WantedBy=timers.target
```

Enable it and inspect the first result:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now instance1-media-gc.timer
sudo systemctl start instance1-media-gc.service
sudo journalctl -u instance1-media-gc.service -n 100 --no-pager
```

The command expires unsaved uploads after 24 hours, retains active orphans for 30 days, moves unshared bytes to date-sharded trash, and purges trash after seven days. It also removes crash-left staging directories after two days. These delays are intentional recovery safeguards; do not replace the command with direct filesystem deletion. See [Rich-text media assets](MEDIA_ASSETS.md).

The Playwright runner is stateless and is rebuilt from a Cognelo tag. Preserve the sandbox `runtime/.env`, `judge0.conf`, encrypted WireGuard configuration/key backups, image digests, and seccomp checksum in the protected configuration backup. Cognelo stores grading outcomes in its own database, so Judge0's submission database is not part of the authoritative Cognelo backup. If an organization nevertheless requires Judge0 submission retention, dump its container database separately:

```bash
cd /srv/cognelo-sandboxes/instance1/runtime
sudo docker compose --env-file .env -f sandbox.compose.yml \
  exec -T judge0-db pg_dump -U judge0 -Fc judge0 \
  > /var/backups/cognelo/instance1/judge0-$(date +%F-%H%M%S).dump
```

Basic restore sequence:

1. Stop the instance's web and API services.
2. Preserve the failed database and storage directory rather than overwriting them.
3. Re-create an empty instance database owned by its instance role.
4. Restore with `pg_restore --clean --if-exists --no-owner`.
5. Restore the storage archive to `shared/storage` and repair ownership.
6. Run `npm run db:migrate:all` from the active deployment.
7. Start the API, check `/api/health`, then start the web process.

## 17. Deploy an update

For the practical tagged-release procedure, including a database backup, optional sandbox coordination, migration, smoke testing, and rollback, follow [DEPLOYMENT_UPGRADE_UBUNTU_APACHE.md](DEPLOYMENT_UPGRADE_UBUNTU_APACHE.md). It keeps the shared storage in place rather than copying it for every routine upgrade. The steps below are only a concise summary.

Before an upgrade, read the concise GitHub Release notes defined by [RELEASE_NOTES_TEMPLATE.md](RELEASE_NOTES_TEMPLATE.md) and the separate private operator checklist. Release authors must record all manual and compatibility requirements privately; production operators are not expected to derive them from changed files. Keep approval and rehearsal records out of public release notes.

Never build over the active deployment and never deploy a mutable branch head such as `main` directly.

1. Create and push a new immutable Git tag for the version being deployed.
2. Fetch and resolve that tag in the instance repository.
3. Create a detached worktree in `deployments/<tag>`.
4. Link its `.env` and `storage` to `shared`.
5. Run `npm ci --include=dev`, Prisma generation, lint, typecheck, tests with the deterministic localhost API URL, and the production build.
6. Back up the database and storage.
7. Stop the API for the migration window.
8. Run `npm run db:migrate:all` from the new tagged deployment.
9. Atomically move `current` to the new deployment.
10. Restart API and web.
11. Verify loopback/public health, the deployed tag/version, service state, and logs without production test data. Login, upload/download, and representative activity workflows must already have passed in isolated preprod.
12. Retain at least one previous tagged deployment until the deployment is accepted.

When the tag changes execution services or `infra/production`, follow the coordinated procedure in [the upgrade runbook](DEPLOYMENT_UPGRADE_UBUNTU_APACHE.md#3-update-the-sandbox-only-when-the-private-upgrade-checklist-requires-it). Switching from synchronous Judge0 to the hardened queued stack requires an application maintenance window; do not put old synchronous clients against the new API. For a compatible Web Design-only update:

1. fetch the new tag on the sandbox host and add a detached worktree as in Section 14.2;
2. build `cognelo/web-design-runner:<new-tag>` from that worktree;
3. review and copy any intentional Compose or Judge0 configuration changes into `runtime/` without overwriting secrets;
4. change only `WEB_DESIGN_RUNNER_IMAGE` in the sandbox `runtime/.env`;
5. run `docker compose config --quiet`, recreate the runner, and check read-only health; both functional sandbox smoke tests must already have passed on the matching image in isolated preprod;
6. deploy the application tag only after the matching runner passes those gates.

Example runner update for a future `cognelo-0.6.0` tag on the sandbox host:

```bash
cd /srv/cognelo-sandboxes/instance1/deployments/cognelo-0.6.0
sudo docker build \
  --file infra/production/web-design-runner.Dockerfile \
  --tag cognelo/web-design-runner:cognelo-0.6.0 \
  .

sudo nano /srv/cognelo-sandboxes/instance1/runtime/.env
cd /srv/cognelo-sandboxes/instance1/runtime
sudo docker compose --env-file .env -f sandbox.compose.yml config --quiet
sudo docker compose --env-file .env -f sandbox.compose.yml \
  up -d --no-deps web-design-runner
curl --fail -H "Authorization: Bearer ${WEB_DESIGN_RUNNER_TOKEN}" http://10.80.0.2:3456/health
```

Judge0, PostgreSQL, Redis, and Playwright base-image upgrades are separate dependency upgrades, not routine restarts. Change a pinned version in a reviewed Cognelo tag, read its upstream migration notes, back up any retained Judge0 data, pull/build it, run the functional smoke tests in isolated preprod, and then roll it into production with read-only health checks. Never use an unattended `docker compose pull` against mutable tags.

Example update to a future `cognelo-0.6.0` tag:

```bash
sudo -u instance1 git -C /srv/cognelo/instance1/repository \
  fetch --prune --tags
sudo -u instance1 git -C /srv/cognelo/instance1/repository \
  rev-parse --verify 'refs/tags/cognelo-0.6.0^{commit}'
sudo -u instance1 git -C /srv/cognelo/instance1/repository \
  worktree add --detach \
  /srv/cognelo/instance1/deployments/cognelo-0.6.0 \
  refs/tags/cognelo-0.6.0

sudo -u instance1 ln -s ../../shared/.env \
  /srv/cognelo/instance1/deployments/cognelo-0.6.0/.env
sudo -u instance1 ln -s ../../shared/storage \
  /srv/cognelo/instance1/deployments/cognelo-0.6.0/storage

sudo -u instance1 /bin/bash -c '
  cd /srv/cognelo/instance1/deployments/cognelo-0.6.0 &&
  set -a && . ./.env && set +a &&
  npm ci --include=dev &&
  npm run db:generate &&
  npm run lint &&
  npm run typecheck &&
  NEXT_PUBLIC_API_URL="http://localhost:3001" npm test &&
  NEXT_PUBLIC_COGNELO_VERSION="0.6.0" npm run build
'

sudo systemctl stop instance1-api
sudo -u instance1 /bin/bash -c '
  cd /srv/cognelo/instance1/deployments/cognelo-0.6.0 &&
  npm run db:migrate:all
'
sudo ln -sfn /srv/cognelo/instance1/deployments/cognelo-0.6.0 /srv/cognelo/instance1/current
sudo chown -h instance1:instance1 /srv/cognelo/instance1/current
sudo systemctl restart instance1-api instance1-web
curl --fail http://127.0.0.1:3101/api/health
curl --fail https://instance1.example.com/api/health
```

Code rollback is a symlink switch to a previous tag only when the new database migrations are backward-compatible. Otherwise restore the pre-deployment database and storage backups before starting the previous tagged deployment.

After a deployment is accepted and no longer needed for rollback, remove its worktree through Git rather than deleting it by hand:

```bash
sudo -u instance1 git -C /srv/cognelo/instance1/repository \
  worktree remove /srv/cognelo/instance1/deployments/cognelo-0.5.0
sudo -u instance1 git -C /srv/cognelo/instance1/repository \
  worktree prune
```

## 18. Logs and troubleshooting

Instance administrators can use **Settings → System logs** to filter backend incidents and reveal encrypted raw diagnostics. Configure the existing instance credential encryption key for detail capture. For retained incidents from earlier releases or database outages, follow the [single-unit journal import procedure](SYSTEM_ERRORS.md#existing-journal-events-and-outage-recovery).

```bash
# Node services
sudo journalctl -u instance1-api -n 200 --no-pager
sudo journalctl -u instance1-web -n 200 --no-pager
sudo journalctl -u instance1-api -f

# Authentication session rejections (reason plus opaque reference; never tokens/emails)
sudo journalctl -u instance1-api --since '30 minutes ago' --no-pager | grep 'auth_session_rejected'

# Apache
sudo tail -f /var/log/apache2/instance1-cognelo-error.log
sudo tail -f /var/log/apache2/instance1-cognelo-access.log

# PostgreSQL
sudo journalctl -u postgresql -n 200 --no-pager

# WireGuard on both hosts
sudo journalctl -u wg-quick@wg0 -n 200 --no-pager
sudo systemctl status wg-quick@wg0 --no-pager
sudo wg show wg0

# Configuration and listeners
sudo apachectl configtest
sudo apachectl -S
sudo ss -ltnp

# Service and application health
systemctl is-active instance1-api instance1-web apache2 postgresql
curl --fail http://127.0.0.1:3101/api/health
curl --fail https://instance1.example.com/api/health
```

On the sandbox host:

```bash
cd /srv/cognelo-sandboxes/instance1/runtime
sudo docker compose --env-file .env -f sandbox.compose.yml ps
sudo docker compose --env-file .env -f sandbox.compose.yml logs --tail=200
sudo docker compose --env-file .env -f sandbox.compose.yml logs -f judge0-server judge0-workers
sudo docker compose --env-file .env -f sandbox.compose.yml logs -f web-design-runner
sudo docker stats
sudo ss -ltnp | grep -E '10\.80\.0\.2:(2358|3456)\b'
curl --fail -H "Authorization: Bearer ${WEB_DESIGN_RUNNER_TOKEN}" http://10.80.0.2:3456/health
```

Common failure causes:

- `502 Proxy Error`: the mapped Node process is stopped or the Apache port does not match systemd.
- API health returns `500`: inspect the API journal and verify `DATABASE_URL`, database ownership, and migrations.
- Login succeeds locally but not publicly: verify `NODE_ENV=production`, HTTPS, `CORS_ORIGIN`, `NEXT_PUBLIC_API_URL`, and that the web build used the production `.env`.
- A user is redirected to sign-in: inspect `auth_session_rejected` events for `token_expired`, `token_invalid`, `user_missing`, `user_inactive`, or `auth_version_mismatch`. The opaque `sessionReference` can correlate repeated rejections for the same account without logging its identifier. A temporary network, API, or database failure should show the in-app reconnecting warning and must not create this event or clear the browser session.
- Upload succeeds but files disappear after deployment: the deployment's `storage` symlink is missing or points to the wrong instance.
- Rich-text image returns `403`: verify the viewer still has bank/course/assignment access and the owning content was saved so the staged upload became active. Do not work around it with a public Apache alias.
- Rich-text media garbage collection fails: run `npm run media:gc` as the instance account, verify `MEDIA_STORAGE_ROOT`, storage ownership, and database connectivity, then inspect the service journal before retrying deletion.
- A plugin is absent from the picker: activate and enable it in administrator settings; also verify its external dependency when applicable.
- Browser calls the wrong hostname: rebuild the web application after correcting `NEXT_PUBLIC_API_URL`; changing it only at runtime is insufficient.
- Safe Exam Browser does not open the selected activity: verify SEB is installed, `API_PUBLIC_URL` is the public HTTPS origin, Apache proxies `/api`, and the browser was allowed to open the external `sebs://` application. If direct launch is blocked, use the dialog's configuration download and inspect the API journal for `SAFE_EXAM_BROWSER_*` errors.
- Email or runner configuration cannot save or test a credential: verify that `EMAIL_CREDENTIALS_ENCRYPTION_KEY` contains the same 64 hexadecimal characters used when the secret was stored, then inspect the API journal.
- SMTP or Microsoft Graph rejects a test: verify relay credentials and TLS settings, or the Entra tenant/application IDs, client-secret validity, `Mail.Send` administrator consent, sender-mailbox access policy, and sender address.
- Email arrives in spam: verify SPF, DKIM, and DMARC alignment for the visible sender domain and inspect the message authentication headers; changing Cognelo's transport alone does not repair domain reputation.
- `ECONNREFUSED` for Judge0 or the runner: verify the saved endpoint in **Settings → Runners**, check the latest handshake with `wg show wg0` on the application host, then the WireGuard/UFW configuration and `docker compose ps` and logs on the sandbox host.
- Judge0 returns `401 Unauthorized`: ensure `AUTHN_TOKEN` in `judge0.conf` exactly matches the encrypted token entered under **Settings → Runners → Judge0**, save it again if necessary, and repeat the capability test.
- Judge0 returns a limit validation error: compare the limits sent by the coding-exercise plugin with `MAX_*` and `ALLOW_ENABLE_*` in `judge0.conf`.
- Judge0 C/C++ submissions fail to link `sqrt`, threads, `dlopen`, or realtime functions: confirm `configure-languages.sql` is beside `sandbox.compose.yml`, inspect `docker compose ps -a judge0-language-config` and its logs, rerun the one-shot service, then recreate the workers. Do not enable submission-controlled compiler options as a workaround.
- Chromium fails to launch: verify the runner image version matches `@playwright/test`, the official seccomp profile is readable, and the container is running as `pwuser`; inspect runner logs before changing security options.
- A web-design exercise cannot load an external font, script, or image: expected in the hardened deployment; the runner has no outbound network. Include required assets in the exercise instead.

## 19. Production security checklist

- Use SSH keys and restrict SSH source addresses where practical.
- Keep Ubuntu, Node.js, Apache, PostgreSQL, and sandbox images patched.
- On the application host expose only 22, 80, and 443. On the sandbox host,
  expose only restricted SSH and WireGuard UDP from the application public IP
  in the reference topology. In the firewall-only exception, expose the two
  fixed-address socket listeners only to the application host's fixed public
  IPv4. Restrict SSH source addresses where possible.
- Keep PostgreSQL and Node listeners on loopback.
- Use a unique JWT secret and database credentials per instance.
- Use a unique email-credential encryption key per instance, protect it with `.env` backups, and never rotate or remove it without replacing stored email credentials and invalidating outstanding verification codes.
- Protect `.env`, backups, and deploy keys; never commit them.
- Do not run production services as root.
- Do not use the development seed in production.
- Do not deploy the development runner Compose configuration as production.
- Keep untrusted code execution off the database/application host when possible.
- In the reference topology, bind host socket proxies only to the sandbox WireGuard address and allow those ports on `wg0` only from the matching application peer. If the firewall-only exception is explicitly accepted, bind to the fixed public IPv4 address and admit only the fixed application-host IPv4 address.
- Keep each instance's sandbox Compose project, Judge0 token, ports, volume,
  WireGuard subnet, and keys separate unless the same-operator shared-stack
  exception in Section 15 has been explicitly selected and tested.
- Run the Playwright runner as `pwuser` with the checked-in resource limits and the matching official seccomp profile.
- Keep the sandbox Compose network internal; do not grant learner executions outbound access without a separately reviewed proxy policy.
- Pin sandbox images and record approved image digests; do not deploy `latest`.
- Configure off-host backups and verify restoration.
- Enable the instance-specific media garbage-collection timer and monitor its journal.
- Review Apache and authentication logs. Cognelo does not yet provide centralized login rate limiting, so add edge/WAF controls before exposing a high-risk public instance.
- Test certificate renewal with `certbot renew --dry-run` after every TLS configuration change.

## 20. Deployment acceptance checklist

Complete functional items below in isolated preprod before deployment. On production, perform authorized setup and read-only infrastructure, version, health, log, and backup checks only; do not create test accounts or submissions.

- [ ] DNS resolves only to intended addresses.
- [ ] UFW exposes only approved public ports.
- [ ] PostgreSQL, direct Node web/API listeners, Judge0, and the Playwright runner are not publicly reachable; only Apache exposes Cognelo over HTTPS.
- [ ] Core and plugin migrations complete without errors.
- [ ] `/api/health` succeeds locally and through HTTPS.
- [ ] In preprod, the administrator can sign in and change their password.
- [ ] In preprod, the administrator can save the chosen email route and deliver a test to an external address; received headers show expected SPF, DKIM, and DMARC results.
- [ ] In preprod, a newly created test account receives its first-login code at an external address, cannot access normal routes before verification, and can access its role landing page after entering the code.
- [ ] Required plugins are activated and enabled; unused plugins remain disabled.
- [ ] In preprod, an uploaded file survives a service restart and deployment switch.
- [ ] In preprod, a representative student submission reaches the gradebook.
- [ ] Sandbox containers remain on the internal Docker network with no outbound access; host socket proxies bind only to the selected WireGuard address, or to the explicitly accepted firewall-only public address restricted to the application host.
- [ ] In the reference topology, both WireGuard interfaces return automatically
  after reboot, show a recent handshake, and expose no sandbox API on the
  public interface. In the firewall-only exception, both socket units return,
  the application host can reach them, and non-allowlisted sources time out.
- [ ] Judge0 authentication rejects a missing/incorrect token and accepts the configured token.
- [ ] In preprod, the Judge0 Python execution smoke test returns `Accepted` and `5`.
- [ ] In preprod, the Judge0 C system-library smoke test returns `Accepted` and `2.000`.
- [ ] In preprod, the Playwright runner smoke test reports `completed`, `1 / 1`.
- [ ] In preprod, one real coding exercise and one real web-design exercise reach the gradebook.
- [ ] Database and storage backups complete and exist off-host.
- [ ] Logs contain no secrets or recurring startup errors.
