# Metr Backend

NestJS monorepo with two HTTP services:

| Service | Folder | Default port | Responsibility |
| --- | --- | --- | --- |
| **User Service** | `user-service/` | `3000` | Auth (OTP), profile, follows, Deal contact preference, soft-delete, account management |
| **Content Service** | `content-service/` | `3001` | Posts, search, timeline, map, Deal, tags, comments, likes, reports, CMS (about/legal), contact |

Published listing identity: `videoId` === `postId` (same UUID).

---

## Prerequisites

Install these first:

| Requirement | Notes |
| --- | --- |
| **Node.js** | v22+ recommended (matches local Nest tooling) |
| **npm** | Comes with Node |
| **PostgreSQL** | Required. Local or hosted (e.g. Supabase). Both services use the **same** database. |
| **Git** | To clone the repo |

### Optional (not required to run)

| Component | If missing |
| --- | --- |
| **OpenSearch / Elasticsearch** | Free-text search falls back to Postgres |
| **ScyllaDB** | Keyed listing store falls back to Postgres |
| **4Jawaly SMS** | OTP codes are printed in the **server console** instead of SMS |

---

## Architecture (short)

- **Postgres** = source of truth (users, posts, comments, likes, reports, CMS, …)
- **ScyllaDB** (optional) = fast published-listing store + engagement dual-write
- **OpenSearch** (optional) = free-text / tag search → hydrate full docs from Scylla/Postgres

---

## 1. Clone & install

```bash
git clone <repo-url>
cd Metr   # or Murabba-BE-CRM

cd user-service
npm install

cd ../content-service
npm install
```

---

## 2. Create the database

### Local Postgres example

```bash
# create DB (once)
createdb metr
# or via psql:
# CREATE DATABASE metr;
```

Typical local connection:

| Variable | Example |
| --- | --- |
| `DB_HOST` | `127.0.0.1` |
| `DB_PORT` | `5432` |
| `DB_USER` | `postgres` |
| `DB_PASSWORD` | your password |
| `DB_NAME` | `metr` |
| `DB_SSL` | `false` |

### Hosted (Supabase / cloud)

Use the pooler host/port from your provider. Set `DB_SSL=true`.

Use the **same** `DB_*` values in **both** services.

---

## 3. Environment files

**Never commit `.env`.** Only `.env.example` is in git.

```bash
# user-service
cd user-service
cp .env.example .env

# content-service
cd ../content-service
cp .env.example .env
```

Edit each `.env` with your real values.

### Shared / important values

| Variable | Used by | Required | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | both | no | `development` / `production` / `test` |
| `DB_HOST` | both | **yes** | Postgres host |
| `DB_PORT` | both | **yes** | Postgres port |
| `DB_USER` | both | **yes** | Postgres user |
| `DB_PASSWORD` | both | **yes** | Postgres password |
| `DB_NAME` | both | **yes** | Database name (same for both) |
| `DB_SSL` | both | no | `true` / `false` |
| `JWT_SECRET` | both | **yes** (user) | Must be the **same** string in both services so content-service can verify JWTs |
| `ADMIN_API_KEY` | both | recommended | Header `x-admin-key` for admin routes |

### User service (`user-service/.env`)

| Variable | Required | Description |
| --- | --- | --- |
| `HTTP_PORT` | no | Default `3000` |
| `JWT_SECRET` | **yes** | JWT signing secret |
| `JWT_EXPIRES_IN_SECONDS` | no | Default `604800` (7 days) |
| `JAWALY_API_KEY` | no | 4Jawaly SMS |
| `JAWALY_API_SECRET` | no | 4Jawaly SMS |
| `JAWALY_SENDER` | no | 4Jawaly sender name |
| `UPLOAD_DIR` | no | Profile photo folder (default `uploads`) |
| `ADMIN_API_KEY` | recommended | Admin restore, etc. |
| `CONTENT_SERVICE_URL` | no | Default `http://localhost:3001` (used when soft-delete unpublishes advertiser posts) |

### Content service (`content-service/.env`)

| Variable | Required | Description |
| --- | --- | --- |
| `HTTP_PORT` | no | Default `3001` |
| `JWT_SECRET` | recommended | Same as user-service |
| `ADMIN_API_KEY` | recommended | Admin CMS / reports / deactivate posts |
| `OTP_SECRET` | no | Recovery OTP hashing (defaults exist for dev) |
| `JAWALY_*` | no | Recovery SMS (else console OTP) |
| `UPLOAD_DIR` | no | Post media uploads |
| `SHARE_BASE_URL` | no | Public origin for share links (`/video/:videoId`). Default `http://localhost:3001` |
| `CONTENT_PUBLIC_URL` | no | Public origin for share-preview thumbnails. Default `http://localhost:3001` |
| `APP_VERSION` / `APP_BUILD` / `APP_CHANNEL` | no | `/version` response |
| `ELASTICSEARCH_NODE` | no | OpenSearch/ES URL; empty = Postgres text search |
| `ELASTICSEARCH_USERNAME` | no | Basic auth user |
| `ELASTICSEARCH_PASSWORD` | no | Basic auth password |
| `ELASTICSEARCH_INDEX` | no | Default `metr_videos` |
| `SCYLLA_CONTACT_POINTS` | no | Comma-separated hosts; empty = Postgres store |
| `SCYLLA_DATACENTER` | no | Default `datacenter1` |
| `SCYLLA_KEYSPACE` | no | Default `metr` |
| `SCYLLA_USERNAME` / `SCYLLA_PASSWORD` | no | If cluster auth enabled |
| `SCYLLA_SSL` | no | `true` / `false` |
| `SCYLLA_CA_PATH` | no | CA cert path when SSL |
| `SCYLLA_PORT` | no | Default `9042` (or `9142` with SSL) |
| `SCYLLA_REPLICATION_FACTOR` | no | Used when creating keyspace |

### Minimal local `.env` example (Postgres only)

**user-service/.env**

```env
NODE_ENV=development
HTTP_PORT=3000
DB_HOST=127.0.0.1
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=1234
DB_NAME=metr
DB_SSL=false
JWT_SECRET=metr-dev-jwt-secret
JWT_EXPIRES_IN_SECONDS=604800
ADMIN_API_KEY=metr-dev-admin-key
CONTENT_SERVICE_URL=http://localhost:3001
```

**content-service/.env**

```env
NODE_ENV=development
HTTP_PORT=3001
DB_HOST=127.0.0.1
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=1234
DB_NAME=metr
DB_SSL=false
JWT_SECRET=metr-dev-jwt-secret
CAPTCHA_SECRET=metr-dev-captcha-secret
ADMIN_API_KEY=metr-dev-admin-key
OTP_SECRET=metr-content-otp-dev-secret
ELASTICSEARCH_NODE=
SCYLLA_CONTACT_POINTS=
```

---

## 4. Run database migrations

Schema is applied with TypeORM migrations (`synchronize` is **off**).

Run migrations in **both** services (each owns its tables):

```bash
cd user-service
npm run migration:run

cd ../content-service
npm run migration:run
```

Useful commands:

```bash
npm run migration:show     # list migrations
npm run migration:revert   # undo last migration
```

---

## 5. Start the servers

Use **two terminals**:

```bash
# Terminal 1 — auth / users
cd user-service
npm run start:dev

# Terminal 2 — content / posts / search
cd content-service
npm run start:dev
```

### Health checks

```bash
curl http://localhost:3000/health
curl http://localhost:3001/health
```

Expected: `{ "status": "ok", "service": "user-service|content-service", ... }`

### Production-style start

```bash
cd user-service
npm run build
npm run start:prod

cd ../content-service
npm run build
npm run start:prod
```

---

## 6. Auth headers & OTP (local)

| Kind | Header |
| --- | --- |
| User JWT | `Authorization: Bearer <accessToken>` |
| Admin | `x-admin-key: <ADMIN_API_KEY>` |

**OTP:** if 4Jawaly is not configured, look in the Nest console for:

```text
OTP for +9665…: 123456
```

Copy that 6-digit code into `POST /auth/otp/verify`.

---

## 7. Common scripts (each service)

| Command | Description |
| --- | --- |
| `npm run start:dev` | Dev server with watch |
| `npm run build` | Compile to `dist/` |
| `npm run start:prod` | Run compiled app |
| `npm run migration:run` | Apply migrations |
| `npm test` | Unit + HTTP tests (no database or external services needed) |
| `npm run typecheck` | TypeScript check including spec files |
| `npm run lint` | ESLint (auto-fix) |
| `npm run lint:check` | ESLint without fixing (for CI) |
| `npm run verify` | **Run before every deploy:** typecheck → lint:check → test → build |
| `npm run test:e2e` | user-service only: end-to-end against a real Postgres from `.env` |
| `npm run format` | Prettier |

Tests live next to the code as `src/**/*.spec.ts`. Each service also has
`src/app.http.spec.ts`, which boots every controller over HTTP with mocked
services but real guards and the same `ValidationPipe` as `main.ts`, so it
checks routing, auth (JWT / admin key), and request validation.

---

## 8. What each service exposes (overview)

### User service `:3000`

- Auth: signup / login / OTP verify / resend / logout
- Profile: me / photo
- Account management: change mobile, delete account (soft-delete)
- Follows: search / suggested / follow / unfollow
- Deal preference: `contactVisible` on profile; `GET /users/:id/deal`
- Admin: restore soft-deleted user

### Content service `:3001`

- Advertiser posts: draft → license → media → publish
- Search / listing feed, tags, timeline (Public / Following)
- Map browsing: `GET /map/hotspots`, `GET /map/videos` (bbox + heat clusters, max 500)
- Live map activity: `GET /map/activity` (past 24 hours heat map, guest OK)
- Posts may include `latitude` / `longitude` (WGS84) for map pins
- Deal: `GET /videos/:videoId/deal` (auth) → name, WhatsApp `wa.me`, city
- Share: `GET/POST /videos/:videoId/share` (guest OK) → unique link, preview, share count; `GET /video/:videoId` HTML fallback with Open Graph tags
- Rent/Buy filters (`purpose`)
- Comments, likes, reports (+ My Reports)
- Public CMS: about / help / version / languages / terms / privacy
- Contact Us (+ guest captcha, logged-in `userId`) + guest recovery OTP
- Admin CMS (incl. legal) + report queue + deactivate advertiser posts

Errors are bilingual:

```json
{ "error": "CODE", "message": { "en": "...", "ar": "..." } }
```

---

## 9. Troubleshooting

| Problem | Fix |
| --- | --- |
| `EADDRINUSE` on 3000/3001 | Stop the process using that port, then restart |
| DB connection errors | Check `DB_*`, firewall, and that database `metr` exists |
| Migrations fail | Ensure Postgres is up; run `migration:run` in each service |
| JWT 401 on content routes | Same `JWT_SECRET` in both `.env` files |
| OpenSearch DNS / connection warnings | Safe to ignore locally if `ELASTICSEARCH_NODE` is empty or unreachable — Postgres fallback is used |
| Scylla not connected | Leave `SCYLLA_CONTACT_POINTS` empty for Postgres-only mode |
| No SMS OTP | Read the code from the user-service / content-service terminal logs |

---

## 10. Project layout

```text
Metr/
├── README.md                 ← this file
├── docs/                     ← latest change notes (md + pdf)
├── postman/                  ← Metr-API.postman_collection.json
├── user-service/             ← :3000
│   ├── .env.example
│   ├── src/
│   └── package.json
└── content-service/          ← :3001
    ├── .env.example
    ├── src/
    └── package.json
```

---

## Quick start checklist

1. Install Node 22+ and PostgreSQL  
2. Create database `metr`  
3. `cp .env.example .env` in **both** services and fill `DB_*` + shared `JWT_SECRET`  
4. `npm install` in both  
5. `npm run migration:run` in both  
6. `npm run start:dev` in both  
7. Hit `/health` on `3000` and `3001`  
