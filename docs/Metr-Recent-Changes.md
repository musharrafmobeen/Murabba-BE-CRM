# Metr Backend — Latest Changes

**Audience:** frontend, QA, stakeholders  
**Date:** 18 December 2026  
**Services:** `user-service` (`:3000`) · `content-service` (`:3001`)  
**Postman:** `postman/Metr-API.postman_collection.json`  
**Branch:** `main`

This note covers the backend work requested after Search and Follow landed on the app: Follow feed cleanup, author role on videos, search/filter gaps, My Reports message, username change, account-recovery check order, and the 1 Dec timeline leftovers (`cityAr`, location, guest device ID).

The previous handoff (Map, Terms & Privacy, Contact captcha, Deal) is unchanged and still live.

Errors stay bilingual:

```json
{ "error": "CODE", "message": { "en": "...", "ar": "..." } }
```

---

## 1. Follow — content-service + user-service

### Following feed

`GET /timeline?tab=following` (and `/timeline/following`) now keeps only follows whose target is still an **ACTIVE advertiser**.

If a followed account is no longer an advertiser, or is inactive:

- their videos are left out of the Following feed
- the stale `follows` row is deleted

A migration also deletes those stale rows once: `DeleteStaleFollows`.

### Author role on videos

Timeline items and search video cards (including `GET /search/videos/:id`) now include the author’s **current** role, loaded from `users` at read time:

| Field | Meaning |
| --- | --- |
| `advertiserIsAdvertiser` | `true` only when the author is an ACTIVE advertiser |
| `canFollow` | same value — hide Follow when `false` |

Use these on old videos after a role change. Do not rely on a role stored at publish time.

---

## 2. Search and filter — content-service

### `cityId` without Rent/Buy

`GET /search/videos?cityId=...` and `GET /timeline?cityId=...` no longer return `FILTER_PURPOSE_REQUIRED`.

Purpose is still required when **type**, **price**, or **area** is set.

`GET /timeline/filters` now includes:

```json
"rules": {
  "purposeRequiredWhenFiltering": true,
  "cityIdAllowedWithoutPurpose": true,
  "persistence": "client"
},
"areaUnits": [
  { "value": "SQM", "label": { "en": "sqm", "ar": "م²" } },
  { "value": "SQFT", "label": { "en": "sqft", "ar": "قدم²" } }
]
```

### `q` on `GET /search/videos`

Typed text can be combined with city, purpose, type, price, area, tags, and sort:

`GET /search/videos?q=garden&cityId=...&purpose=RENT&sort=liked`

### Area filter

`GET /timeline` and `GET /search/videos` accept:

| Query | Notes |
| --- | --- |
| `minArea` | non-negative number |
| `maxArea` | non-negative number, must be ≥ `minArea` |
| `areaUnit` | `SQM` (default) or `SQFT` |

Stored listings keep `areaSqm`. `SQFT` is converted with `1 sqft = 0.09290304 sqm`. Listings with no area are excluded when an area bound is set. Area requires `purpose`, same as price.

New errors: `FILTER_AREA_INVALID`, `FILTER_AREA_UNIT_INVALID`.

Timeline and search items now also return `areaSqm` (`null` when unset).

---

## 3. Other API fixes

### My Reports message

`GET /videos/reports/me` now returns `message` (the text the user wrote, or `null`).

### Change username

`PATCH /auth/me` accepts `username`.

- 3–20 characters: letters, numbers, `_`, `-`
- case-insensitive uniqueness
- `USERNAME_INVALID` → 400
- `USERNAME_TAKEN` → 409

The live availability check is still `GET /users/username/available?username=`.

### Account recovery check order

`POST /contact` with `type=ACCOUNT_RECOVERY` now checks message length, type, and rate limit **before** consuming the verified OTP. A short message or a rate-limited retry no longer burns the code.

---

## 4. Timeline leftovers from 1 Dec — content-service

### `cityAr`

Every timeline item now includes `cityAr` from the cities catalog (Arabic name). Search videos already returned `cityAr`.

### User location

`GET /timeline`, `/timeline/public`, and `/timeline/following` accept `lat` and `lng` together (WGS84).

- Search input wins: if `q` or `cityId` is present, location is stored but the feed is **not** re-ranked by distance
- Otherwise published listings with coordinates are ordered nearest first; listings without a pin follow
- Logged-in users: last location is stored on the session user
- Response echoes `location: { lat, lng, source: "request" | "saved" }`

Errors: `TIMELINE_LOCATION_INVALID` when only one of `lat`/`lng` is sent, or the values are out of range.

### Guest device ID

Guests can send `deviceId` as a query param or `x-device-id` header (8–128 characters: letters, numbers, `.`, `_`, `-`).

When a guest later calls timeline with that device ID and no `lat`/`lng`, the last saved location is reused (`source: "saved"`).

Error: `TIMELINE_DEVICE_INVALID`.

---

## 5. Tests and deploy check

Each service:

```bash
npm run verify
```

That runs typecheck → lint (no auto-fix) → tests → build.

| Service | Tests |
| --- | --- |
| content-service | 238 passing (31 files) |
| user-service | 99 passing (14 files) |

`npm test` does **not** need Postgres, OpenSearch, or Scylla.

Live check on 18 Dec 2026 against the running servers:

- health on `:3000` and `:3001`
- `cityId` without purpose on search and timeline
- `q` on `/search/videos`
- area filter with `SQFT` on search and `SQM` on timeline
- type without purpose still `FILTER_PURPOSE_REQUIRED`
- timeline `cityAr`, `advertiserIsAdvertiser`, lat/lng ranking, guest `deviceId` reuse
- signup / OTP / `PATCH /auth/me` username
- report create + `GET /videos/reports/me` returns `message`
- recovery short message returns `MESSAGE_TOO_SHORT`

OpenSearch host in `.env` was unreachable; search used the Postgres fallback.

`user-service` `npm run test:e2e` still talks to the real database and was not run in this pass.

---

## 6. Migrations to run

```bash
cd user-service && npm run migration:run
cd ../content-service && npm run migration:run
```

| Service | Migration |
| --- | --- |
| user-service | `DeleteStaleFollows` |
| content-service | `CreateTimelineViewerContext` |

These were already applied on the local database used for the live check.

---

## 7. New / changed routes (quick list)

**User `:3000`**

- `PATCH /auth/me` — `username` (plus existing profile fields)

**Content `:3001`**

- `GET /timeline`, `/timeline/public`, `/timeline/following` — `cityId` without purpose; `minArea`, `maxArea`, `areaUnit`; `lat`, `lng`; `deviceId` / `x-device-id`; items add `cityAr`, `areaSqm`, `advertiserIsAdvertiser`, `canFollow`
- `GET /timeline/filters` — area units; `cityIdAllowedWithoutPurpose`
- `GET /search/videos` — `cityId` without purpose; `q`; area filters; same author-role fields
- `GET /videos/reports/me` — `message`
- `POST /contact` — recovery OTP consumed after message and rate-limit checks

Import `postman/Metr-API.postman_collection.json`. Set `adminKey` to your `ADMIN_API_KEY`. After signup, paste the console OTP into `otpCode` and run Verify.
