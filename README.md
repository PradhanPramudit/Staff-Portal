# Staff Portal — Production Cloud & DevOps Architecture Journey

A containerized 3-tier full-stack web application (**React + Vite**, **Node.js + Express**, **PostgreSQL**) built as a real-world platform for practicing **production-grade Cloud & DevOps Engineering** on **AWS**.

> **Project Focus & Transparency:** The application code (frontend UI, Express REST API, and PostgreSQL schema) was accelerated with AI assistance so I could treat it as a realistic, frozen production workload and focus **100% hands-on** on containerization, reverse-proxy networking, Linux/container security, AWS 3-tier cloud architecture, Terraform IaC, CI/CD, and observability.

---

## Architecture (Stage 1 — Local Production Parity)

```text
Browser / LAN Client
        │  HTTP :8080
        ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Docker Private Bridge Network (app-net)                              │
│                                                                      │
│  ┌──────────────────────────────┐                                    │
│  │ frontend                     │  Unprivileged Nginx (:8080)        │
│  │ nginx-unprivileged:1.27      │  • Serves Vite SPA (try_files)     │
│  │ (ONLY host-published port)   │  • Proxies /api/* ──► backend:5000 │
│  └──────────────┬───────────────┘                                    │
│                 │ internal HTTP :5000                                │
│                 ▼                                                    │
│  ┌──────────────────────────────┐                                    │
│  │ backend                      │  Node 20 Alpine (USER node)        │
│  │ Express 5 + TypeScript       │  • HEALTHCHECK: GET /api/health    │
│  │ (not exposed to host)        │  • Graceful SIGTERM/SIGINT drain   │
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

## Production & DevOps Engineering Highlights (Implemented)

- **Multi-stage, Non-Root Containers**
  - `backend/Dockerfile`: 2-stage `node:20-alpine` build (`npm ci` → `npm ci --omit=dev`), copies compiled `dist/` and `src/schema.sql`, drops privileges to `USER node`.
  - `frontend/Dockerfile`: 2-stage `node:20-alpine` → `nginxinc/nginx-unprivileged:1.27-alpine` listening on unprivileged port `8080`.
- **Same-Origin Reverse Proxy (No Hardcoded `localhost`)**
  - Vite builds with `ARG VITE_API_URL=/api`, and `frontend/nginx.conf` proxies `/api/*` → `http://backend:5000` over Docker's private network — eliminating hardcoded `localhost:5000` URLs and production CORS issues.
- **Defense-in-Depth Networking**
  - Only the Nginx entrypoint (`8080:8080`) is published to the host. Both `backend` (`:5000`) and `db` (`:5432`) communicate strictly over the private `app-net` bridge network.
- **Real Health Checks & Ordered Startup**
  - `GET /api/health` pings PostgreSQL (`SELECT 1`) and returns **HTTP `200`** when connected or **HTTP `503`** when disconnected (preventing load balancers from routing traffic to a broken backend).
  - `docker-compose.yml` chains startup with `depends_on: condition: service_healthy` (`db` → `backend` → `frontend`).
- **Graceful Shutdown & Secret Hygiene**
  - Express handles `SIGTERM` and `SIGINT` by draining active HTTP connections (`server.close()`) before closing the PostgreSQL pool.
  - Zero hardcoded credentials in Compose or Dockerfiles; configuration is injected via `.env` (gitignored) with `.env.example` committed.

---

## Cloud Engineering Roadmap (AWS)

| Stage | Scope | Status |
|---|---|---|
| **Stage 1** | Local Production Parity — Multi-stage non-root Dockerfiles, Nginx reverse proxy, private-network `docker-compose.yml`, health checks & graceful shutdown | ✅ Completed |
| **Stage 2** | Target AWS 3-Tier Architecture — VPC (public/private/DB subnets), ALB + ACM HTTPS, ECS Fargate, RDS PostgreSQL, Secrets Manager, least-privilege IAM | 🔜 Next |
| **Stage 3** | Infrastructure as Code — Modular Terraform (`vpc`, `ecr`, `rds`, `alb`, `ecs`), S3 remote state + locking, clean `terraform destroy` hygiene | ⏳ Planned |
| **Stage 4** | CI/CD & Security — GitHub Actions with AWS OIDC (zero static keys), Trivy container CVE scanning, automated ECR push & ECS rolling deploys | ⏳ Planned |
| **Stage 5** | Observability & Cost Guardrails — CloudWatch log retention, `/api/health` & 5xx alarms, AWS Budgets alerts | ⏳ Planned |

---

## Quick Start (Docker Compose)

### Prerequisites
- Docker & Docker Compose v2

### Run Locally
```bash
# 1. Create local environment file from template
cp .env.example .env

# 2. Build images and start the 3-tier stack
docker compose up --build -d

# 3. Verify all services report healthy
docker compose ps
```

- **Web App:** `http://localhost:8080`
- **Health Endpoint (via Nginx proxy):** `http://localhost:8080/api/health`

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
│   ├── src/                 # Express 5 API, PostgreSQL schema & health/shutdown wiring
│   ├── Dockerfile           # Multi-stage non-root Node 20 Alpine image + HEALTHCHECK
│   └── .dockerignore
├── frontend/
│   ├── src/                 # React + Vite + TypeScript SPA
│   ├── Dockerfile           # Multi-stage Vite build → unprivileged Nginx (:8080)
│   ├── nginx.conf           # SPA routing + /api/* reverse proxy
│   └── .dockerignore
├── docker-compose.yml       # 3-tier orchestration (db, backend, frontend, app-net)
└── .env.example             # Environment variable template (no secrets)
```

---

## About the Application Workload

Staff Portal is a Nepali SMB staff attendance, salary advance, and monthly payroll web app (integer paisa math, Saturday weekly-off handling, advance installment recovery, and printable A4 payslips). The app is feature-frozen to serve as a realistic stateful workload for the cloud infrastructure stages above.
