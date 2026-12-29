# Staff Portal — Production Cloud & DevOps Architecture Journey

A containerized 3-tier full-stack web application (**React + Vite**, **Node.js + Express**, **PostgreSQL**) built as a real-world platform for practicing **production-grade Linux, Networking, and Cloud/DevOps Engineering** on the path to **AWS**.

> **Project Focus & Transparency:** The application code (React UI, Express REST API, multi-tenant auth, and PostgreSQL schema) was accelerated with AI assistance so I could treat it as a realistic stateful production workload and focus **100% hands-on** on containerization, Linux server administration, reverse-proxy & zero-trust networking, DNS, security hardening, and cloud architecture.

---

## Current Architecture (Stage 2 — Ubuntu VM, Cloudflare Tunnel & HTTPS)

```text
Browser (HTTPS)
        │  https://staff.pramuditpradhan.com.np
        ▼
Cloudflare Edge (DNS CNAME + TLS Termination + SPF/DKIM Email DNS)
        │  Outbound Encrypted Tunnel (Zero Inbound Router Ports)
        ▼
Ubuntu Server VM (Bridged LAN • OpenSSH • ufw Firewall)
  │  cloudflared (systemd service) ──► http://127.0.0.1:8080 (loopback only)
  ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Docker Private Bridge Network (app-net)                              │
│                                                                      │
│  ┌──────────────────────────────┐                                    │
│  │ frontend                     │  Unprivileged Nginx (:8080)        │
│  │ nginx-unprivileged:1.27      │  • Serves Vite SPA (no-cache HTML) │
│  │ (127.0.0.1:8080 loopback)    │  • Proxies /api/* ──► backend:5000 │
│  │                              │  • Forwards X-Forwarded-Proto/For  │
│  └──────────────┬───────────────┘                                    │
│                 │ internal HTTP :5000                                │
│                 ▼                                                    │
│  ┌──────────────────────────────┐                                    │
│  │ backend                      │  Node 20 Alpine (USER node)        │
│  │ Express 5 + TypeScript       │  • trust proxy + Secure/HttpOnly   │
│  │ (not exposed to host)        │  • HEALTHCHECK: GET /api/health    │
│  │                              │  • Graceful SIGTERM/SIGINT drain   │
│  └──────────────┬───────────────┘                                    │
│                 │ internal TCP :5432                                 │
│                 ▼                                                    │
│  ┌──────────────────────────────┐                                    │
│  │ db                           │  PostgreSQL 16 Alpine              │
│  │ postgres:16-alpine           │  • HEALTHCHECK: pg_isready         │
│  │ (not exposed to host)        │  • Persistent named volume: pgdata │
│  └──────────────────────────────┘                                    │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Cloud, Networking & DevOps Highlights (Implemented)

### Stage 1 — Local Production Parity (Docker, Nginx & Compose)
- **Multi-stage, Non-Root Containers:** 2-stage `node:20-alpine` backend (`npm ci --omit=dev`, `USER node`) and `nginxinc/nginx-unprivileged:1.27-alpine` frontend listening on unprivileged port `8080`.
- **Same-Origin Reverse Proxy:** Baked `VITE_API_URL=/api` at build time and proxied `/api/*` → `http://backend:5000` inside Nginx over Docker's private network.
- **Defense-in-Depth Networking:** `backend` (`:5000`) and `db` (`:5432`) stay strictly inside `app-net` with zero host port exposure.
- **Real Health Checks & Graceful Shutdown:** `GET /api/health` checks PostgreSQL (`SELECT 1`, returning `503` if down), Compose chains startup via `service_healthy`, and Express drains connections cleanly on `SIGTERM`/`SIGINT`.

### Stage 2 — Linux VM Deployment, Zero-Trust Tunneling & Production HTTPS
- **Locked-Down Host & Loopback Binding:** Deployed the Compose stack on a dedicated **Ubuntu Server VM** (Bridged Adapter LAN, OpenSSH, `ufw` firewall) and restricted Nginx publishing to host loopback (`127.0.0.1:8080:8080`).
- **Zero-Open-Port HTTPS Ingress:** Configured a permanent outbound **Cloudflare Tunnel (`cloudflared`)** managed as a `systemd` service, routing `https://staff.pramuditpradhan.com.np` → `http://127.0.0.1:8080` via Cloudflare `CNAME` with full TLS termination.
- **Reverse Proxy, DNS & Production Security Config:** Forwarded `X-Forwarded-For` / `X-Forwarded-Proto` through Nginx (`trust proxy` in Express) for IP rate limiting and `Secure`/`HttpOnly` session cookies over HTTPS; configured Cloudflare `SPF`/`DKIM` DNS records for transactional email (Resend) and environment-driven Google OAuth 2.0 secrets (`.env` gitignored).

---

## Cloud & DevOps Engineering Roadmap

| Stage | Scope | Status |
|---|---|---|
| **Stage 1** | Local Production Parity — Multi-stage non-root Dockerfiles, Nginx reverse proxy, private-network `docker-compose.yml`, health checks & graceful shutdown | ✅ Completed |
| **Stage 2** | Linux VM & Zero-Trust Ingress — Ubuntu Server VM, `ufw`, `127.0.0.1` loopback binding, permanent `cloudflared` tunnel (`systemd`), Cloudflare DNS (`CNAME`, `SPF`/`DKIM`), production HTTPS & multi-tenant auth infra | ✅ Completed |
| **Stage 3** | 24/7 Cloud VPS Hardening — VPS migration, VPN access, SSH key-only authentication (`sshd_config`), and automated PostgreSQL `pg_dump` backups via `cron` | 🔜 Next |
| **Stage 4** | Target AWS 3-Tier Architecture — VPC (public/private/DB subnets), ALB + ACM HTTPS, ECS Fargate / EC2, RDS PostgreSQL, Secrets Manager, least-privilege IAM | ⏳ Planned |
| **Stage 5** | IaC, CI/CD & Observability — Modular Terraform, GitHub Actions with AWS OIDC (zero static keys), Trivy CVE scanning, CloudWatch alarms & budget guardrails | ⏳ Planned |

---

## Quick Start (Docker Compose)

### Prerequisites
- Docker & Docker Compose v2

### Run Locally
```bash
# 1. Create local environment file from template (fill in secrets)
cp .env.example .env

# 2. Build images and start the 3-tier stack
docker compose up --build -d

# 3. Verify all services report healthy
docker compose ps
```

- **Web App (loopback-only):** `http://127.0.0.1:8080`
- **Health Endpoint (via Nginx proxy):** `http://127.0.0.1:8080/api/health`

### Stop & Clean Up
```bash
# Stop containers (preserves PostgreSQL data volume)
docker compose down

# Stop containers and wipe database volume
docker compose down -v
```

---

## Repository Structure

```text
.
├── backend/
│   ├── src/                 # Express 5 API, multi-tenant Postgres schema, auth & health wiring
│   ├── Dockerfile           # Multi-stage non-root Node 20 Alpine image + HEALTHCHECK
│   └── .dockerignore
├── frontend/
│   ├── src/                 # React + Vite + TypeScript SPA + Super Admin Console
│   ├── Dockerfile           # Multi-stage Vite build → unprivileged Nginx (:8080)
│   ├── nginx.conf           # SPA routing, no-cache HTML & /api/* reverse proxy
│   └── .dockerignore
├── docker-compose.yml       # 3-tier orchestration (db, backend, frontend, app-net)
└── .env.example             # Environment variable template (no secrets)
```

---

## About the Application Workload

Staff Portal is a multi-tenant SMB staff attendance, salary advance, and monthly payroll web app (integer paisa math, configurable weekly-off handling, advance caps/installments, printable A4 payslips, and a Super Admin operator console) serving as a realistic stateful workload for the cloud and DevOps stages above.
