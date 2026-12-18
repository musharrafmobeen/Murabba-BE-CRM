# Metr Backend — Latest Changes

**Audience:** frontend, QA, stakeholders  
**Date:** 18 December 2026  
**Services:** `user-service` (`:3000`) · `content-service` (`:3001`)  
**Postman:** `postman/Metr-API.postman_collection.json`  
**Commit:** `8824fa5` on `main`

This note covers the backend work since the last API handoff: Map browsing, Terms & Privacy, guest Contact captcha, the Deal button, cleanup, and the test suite used before deploy.

Errors stay bilingual:

```json
{ "error": "CODE", "message": { "en": "...", "ar": "..." } }
```

---

## 1. Map browsing — content-service

Guest-accessible map of **published** listings that have coordinates.

### New routes

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/map/filters` | none |
| `GET` | `/map/hotspots` | none |
| `GET` | `/map/videos` | none |

### Saving a pin

`PATCH /posts/:id` now accepts `latitude` and `longitude` (WGS84). They must be sent **together**. Range: lat −90…90, lng −180…180. Public post payloads include both fields (`null` when unset).

### Hotspots

Query: `minLat`, `maxLat`, `minLng`, `maxLng` (all required). Optional: `purpose` (`RENT`\|`BUY`), `type`, `minPrice`, `maxPrice`, `postedAfter`, `postedBefore` (ISO date), `precision` (2–6, default 4).

Response is a GeoJSON `FeatureCollection`. Nearby pins in the same grid cell are clustered. Each feature has:

- `videoCount`, `heatIndex` (0–1 relative to the densest cell)
- `sample` — one listing card for the pin
- `truncated` when more than 500 hotspots matched

Empty viewport returns bilingual `MAP_EMPTY` copy.

### Videos in view / hotspot feed

- Bbox: same `minLat`…`maxLng` as hotspots
- After tapping a pin: `lat` + `lng` (cluster cell)
- Paging: `limit` (default 20, max 50), `offset`

### Map errors

`MAP_BBOX_INVALID`, `MAP_COORD_INVALID`, `MAP_DATE_INVALID`, plus the shared filter errors (`FILTER_PURPOSE_*`, `FILTER_PRICE_INVALID`).

---

## 2. Terms & Privacy — content-service

Settings → About & Support.

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/terms` | none |
| `GET` | `/privacy` | none |
| `GET/POST/PATCH/DELETE` | `/admin/legal` | `x-admin-key` |

Public response:

```json
{
  "kind": "TERMS",
  "en": { "menuLabel": "...", "title": "...", "body": "..." },
  "ar": { "menuLabel": "...", "title": "...", "body": "..." },
  "updatedAt": "ISO-8601"
}
```

Only one page per kind is active. Creating or activating a page deactivates the previous one of that kind. Seeded English/Arabic Terms and Privacy ship with the migration.

Admin create requires `kind` (`TERMS`\|`PRIVACY`) and both `en` and `ar` objects. Missing nested content now returns **400** (previously it could pass validation).

---

## 3. Contact Us captcha and logged-in tickets — content-service

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/contact/captcha` | none |
| `POST` | `/contact` | optional Bearer |

**Guest** Contact Us must:

1. `GET /contact/captcha` → `{ captchaId, expiresAt, question: { en, ar } }`
2. `POST /contact` with `captchaId` and `captchaAnswer` (the sum)

Captcha TTL is 10 minutes. Errors: `CAPTCHA_REQUIRED`, `CAPTCHA_INVALID`, `CAPTCHA_EXPIRED`.

**Logged-in** users skip captcha. The ticket stores `userId` and optional `name`.

**Account recovery** still uses OTP (`/contact/recovery/otp/*`) and skips captcha.

Guest types in this environment: `FEEDBACK`, `BUG_REPORT`, `FEATURE_REQUEST`, `ACCOUNT_ISSUE`, `OTHER`, `ACCOUNT_RECOVERY`. Non-recovery tickets need `title`, `message`, `acceptedPrivacy`, and phone or email.

Optional env: `CAPTCHA_SECRET` (falls back to `JWT_SECRET`).

---

## 4. Deal button

Logged-in users can open the poster’s contact card. Guests cannot.

### User preference — user-service

- Profile field `contactVisible` (default `true`)
- `PATCH /auth/me` accepts `{ "contactVisible": false }`
- Soft-delete sets `contactVisible` to `false`
- `GET /users/:id/deal` (JWT) returns the contact card, or `available: false` when hidden

### Video Deal — content-service

`GET /videos/:videoId/deal`

| Caller | Result |
| --- | --- |
| Guest / bad token | **401** `DEAL_LOGIN_REQUIRED` (bilingual login + signup copy in `labels`) |
| Logged-in, contact visible | `available: true` with `name`, `city`, `phone`, `whatsappUrl` (`https://wa.me/<digits>`), `photoUrl` |
| Logged-in, hidden / inactive poster | `available: false`, `DEAL_CONTACT_UNAVAILABLE` |
| Unpublished / missing video | **404** `POST_NOT_FOUND` |

Clicks are logged in `deal_clicks` (rate-limited; contact is still returned if the log is skipped).

---

## 5. Fixes found while reviewing

| Issue | Fix |
| --- | --- |
| Admin create for About, Help, Version, Language, Legal accepted a body with no `en`/`ar` | Required nested objects now return 400 |
| Username search could return soft-deleted advertisers | Search now requires `status: ACTIVE` |
| Scylla city/advertiser lists could throw when Scylla is off | Those methods return an empty list |

No user-facing feature was removed.

---

## 6. Tests and deploy check

Each service:

```bash
npm run verify
```

That runs typecheck → lint (no auto-fix) → tests → build.

| Service | Tests |
| --- | --- |
| content-service | 232 passing (31 files) |
| user-service | 96 passing (14 files) |

`npm test` does **not** need Postgres, OpenSearch, or Scylla. HTTP specs boot every controller with mocked services and the real guards + `ValidationPipe`.

Live check on 18 Dec 2026 against the running servers: health, public CMS, terms/privacy, captcha, map, search, timeline, signup/OTP, profile, Deal (guest 401 + logged-in 200), guest contact with captcha, admin legal. OpenSearch host in `.env` was unreachable; search used the Postgres fallback.

`user-service` `npm run test:e2e` still talks to the real database and was not run in this pass.

---

## 7. Migrations to run

```bash
cd user-service && npm run migration:run
cd ../content-service && npm run migration:run
```

| Service | Migration |
| --- | --- |
| user-service | `AddContactVisible` |
| content-service | `AddPostCoordinates`, `CreateLegalPagesAndContactUser`, `CreateDealClicks` |

These were already applied on the local database used for the live check.

---

## 8. New / changed routes (quick list)

**User `:3000`**

- `PATCH /auth/me` — `contactVisible`
- `GET /users/:id/deal` — JWT

**Content `:3001`**

- `GET /map/filters`, `/map/hotspots`, `/map/videos`
- `GET /terms`, `GET /privacy`
- `GET/POST/PATCH/DELETE /admin/legal`
- `GET /contact/captcha`
- `POST /contact` — captcha for guests; optional JWT
- `GET /videos/:videoId/deal` — JWT (guest 401)
- `PATCH /posts/:id` — `latitude`, `longitude`

Import `postman/Metr-API.postman_collection.json`. Set `adminKey` to your `ADMIN_API_KEY`. After signup, paste the console OTP into `otpCode` and run Verify.
