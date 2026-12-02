---
title: "Self-host free GST billing software"
description: "Run your own copy of Simple Invoicing, the open-source GST billing software, with Docker: try it locally, then run it in production free."
---

# Run your own copy

Simple Invoicing is open source under the MIT licence. If you would rather not run a server, use the [hosted version](https://app.gstbill.in/register). This page is for people comfortable with Docker and server administration.

## Install in one command

On a Linux server or a Mac with [Docker](https://docs.docker.com/get-docker/) (with Docker Compose v2), this sets up your own copy of the same online web app:

```bash
curl -fsSL https://raw.githubusercontent.com/nikhilb2/simple-invoicing-free-gst-billing-software/main/install.sh -o install.sh
less install.sh   # optional: read it first
sh install.sh
```

The first two lines download the script so you can read it before you run it. The script:

1. Checks that Docker, Compose v2, `curl` and `tar` are available. If not, it stops and tells you what to install.
2. Downloads one pinned release from GitHub into `./simple-invoicing`. Set `SI_DIR` to use another folder.
3. Asks for the address people will open (default: this machine's address) and the web port (default 80). Set `SI_URL` and `SI_PORT` to skip the questions, for example in an unattended install.
4. Writes `.env`, `backend/.env.production` and `frontend/.env.production` once, with a random secret key and database password, `DEBUG=false` and no analytics. The files are readable only by you. If they already exist, they are kept.
5. Keeps the database reachable from this server only (`127.0.0.1`).
6. Builds and starts everything, waits for the backend, and creates the first admin.
7. Prints the address, the admin email and a generated password, once. **Change that password under Settings after you log in.**

Run the script again at any time: it keeps your settings, secrets and data. To update to a newer release, use its tag:

```bash
SI_VERSION=<new tag> sh install.sh
```

To stop or start the app, run `docker compose --profile prod stop` or `docker compose --profile prod start` in the install folder. To back up, run `docker compose exec -T db pg_dump -U simple_user simple_invoicing > backup.sql` there, and keep a copy of `backend/.env.production`.

Re-runs and updates keep your settings files as they are: `SI_URL` and `SI_PORT` only apply to the first install. To change the address later, edit `.env`, `backend/.env.production` and `frontend/.env.production` and run the script again. A new release can add settings, so after an update compare your files with the `.env.example` files.

Only the web port is open to other computers. The web server passes `/api` to the backend inside Docker, and the backend's own port (8000) listens on `127.0.0.1` only.

The address is plain `http`. For `https`, put a reverse proxy such as [Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy) or nginx in front that sends everything on your site to `127.0.0.1:80` (your web port), then install with the https address:

```bash
SI_URL=https://bill.example.com sh install.sh
```

This is the same online web app on your own server, not an offline or desktop version.

The rest of this page describes the manual steps and every setting.

## Try it locally

You need [Docker](https://docs.docker.com/get-docker/) with Docker Compose.

```bash
git clone https://github.com/nikhilb2/simple-invoicing-free-gst-billing-software.git
cd simple-invoicing-free-gst-billing-software

cp .env.example .env
cp backend/.env.example backend/.env.development
cp frontend/.env.example frontend/.env.development

make dev
make seed
```

Then open:

- App: `http://localhost:5173`
- API: `http://localhost:8000`, with docs at `/docs`

`make seed` creates the admin login `admin@simple.dev` with password `Admin@123`. **Change it straight away** in **Settings → Security**. Database changes are applied automatically when the backend starts.

## Run it in production

Use `make prod`, or `docker compose --profile prod up -d`, behind a reverse proxy with HTTPS. See [DOCKER.md](https://github.com/nikhilb2/simple-invoicing-free-gst-billing-software/blob/main/DOCKER.md) for the details.

**Required** in `backend/.env.production`:

| Setting | Value |
|---|---|
| `ENVIRONMENT` | `production` |
| `SECRET_KEY` | A strong random value of at least 32 characters. |
| `SMTP_ENCRYPTION_KEY` | Required in production, or the backend refuses to start. |
| `DATABASE_URL` | Your PostgreSQL database, with strong credentials. |
| `DEBUG` | `false` |

In the frontend, set `VITE_API_BASE_URL=/api`. The Docker setup already serves `/api` from the same address as the app and keeps the backend port on `127.0.0.1` only, so only the web port is open.

**Usually also set:**

| Setting | Why |
|---|---|
| `PUBLIC_API_BASE_URL`, `PUBLIC_APP_BASE_URL` | Your `https://` addresses. Needed for email links, Google sign-in and AI assistants. |
| `BACKUP_ENCRYPTION_KEY`, and a volume at `BACKUP_DIR` | Keep the key safe, and let backups survive restarts. |
| `MCP_WRITE_ENABLED=true` | Only if assistants should be able to change data. |
| `PLATFORM_SMTP_*` | Turns on **Forgot password?** emails. |
| `OAUTH_GOOGLE_CLIENT_ID`, `OAUTH_GOOGLE_CLIENT_SECRET` | Turns on Google sign-in. |

[ENV.md](https://github.com/nikhilb2/simple-invoicing-free-gst-billing-software/blob/main/ENV.md) documents every setting.

## How a self-hosted copy differs

By default a copy runs as one organisation (`DEPLOYMENT_MODE=single_tenant`):

- There is no public sign-up. Create users through the [API](../getting-started/team#add-team-members).
- Every user reaches every company with one role.
- A new install starts with one company, named "Default Company", and a limit of one company. To allow more, run `UPDATE global_settings SET max_companies = 5;` in the database (for the Docker install: `docker compose exec db psql -U <POSTGRES_USER> -d <POSTGRES_DB>`).
- Sending email needs an [SMTP configuration](../settings/email#on-a-self-hosted-copy).
- [Backups](../settings/backups) are yours to run and keep.

Running a public multi-user site needs `DEPLOYMENT_MODE=shared_hosting` and more setup. See ENV.md first.

## Get involved

Bug reports and pull requests are welcome on [GitHub](https://github.com/nikhilb2/simple-invoicing-free-gst-billing-software). See [CONTRIBUTING.md](https://github.com/nikhilb2/simple-invoicing-free-gst-billing-software/blob/main/CONTRIBUTING.md).
