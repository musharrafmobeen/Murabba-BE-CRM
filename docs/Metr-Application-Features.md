# Metr Application — Current Features & API Reference

**Audience:** frontend, QA, stakeholders  
**Date:** 30 November 2026  
**Services:** `user-service` (`:3000`) · `content-service` (`:3001`)  
**Routes inventory (old + new):** `docs/Metr-API-Routes.json`  
**Postman:** `postman/Metr-API.postman_collection.json`

This document describes **everything currently implemented** on the local backends: auth, soft-delete, account management (change mobile), follows, advertiser posts, tags, timeline, Rent/Buy filters, search, comments, likes, reports (incl. My Reports), CMS, and contact/recovery — with curls and response shapes.

**Local verification (30 Nov 2026):** user-service **52** unit tests · content-service **88** unit tests · all smoke scripts green (`auth-isactive`, `account-management`, `comments-reports`, `tags-search`, `filter-purpose`, `extensive`, `full-local`).

---

## 1. Architecture snapshot

| Layer | Role |
| --- | --- |
| **Postgres** | Canonical source of truth (users, posts, comments, likes, reports, CMS) |
| **ScyllaDB** (optional) | Video/listing store + engagement dual-write when `CONTACT_POINTS` set |
| **OpenSearch** (optional) | Free-text search; falls back to Postgres if unavailable |
| **user-service :3000** | Auth, profile, follows, admin user restore |
| **content-service :3001** | Posts, search, engagement, CMS, contact |

**Identity rule:** published listing `videoId` === `postId` (same UUID).

**Errors (bilingual):**

```json
{ "error": "CODE", "message": { "en": "...", "ar": "..." } }
```

Show `message.en` or `message.ar` from the device language. Map UI to `error`, not HTTP alone.

**Auth headers**

| Kind | Header |
| --- | --- |
| User JWT | `Authorization: Bearer <accessToken>` |
| Admin | `x-admin-key: <ADMIN_API_KEY>` (local default often `metr-dev-admin-key`) |

---

## 2. Old vs new (quick map)

| Status | Meaning |
| --- | --- |
| **Old** | Documented in Sep/Oct Frontend API Guide |
| **Changed** | Same path, new behavior/fields |
| **New** | Added since that guide |

### Changed

- `POST /auth/login` → returns `isActive` / `recoverable`
- `POST /auth/otp/verify` → JWT for signup/login; `{ ok, phoneChanged, user }` for change-mobile
- `DELETE /auth/account` → soft-delete (`INACTIVE`) + bilingual success message
- `GET /search/videos` → purpose `RENT|BUY` required when filtering by type/city/price

### New feature groups

1. Admin restore user  
2. Advertiser posts draft → publish  
3. Search / listing feed (+ `likeCount`, `commentCount`, tags, purpose)  
4. Video comments (1-level replies + reactions)  
5. Video likes / liked tab  
6. Report video + **My Reports** + admin queue  
7. Admin deactivate advertiser posts  
8. **Search by Tags** (suggest + ANY/ALL)  
9. **TikTok-style Timeline** (public / following)  
10. **Filter Rent/Buy** (+ property type, city, price)  
11. **Settings → Account Management** (change mobile OTP + delete warning catalog)

Full machine-readable list: **`docs/Metr-API-Routes.json`**.

---

## 3. Health

```bash
curl http://localhost:3000/health
curl http://localhost:3001/health
```

**200** `{ "status":"ok", "service":"user-service|content-service", "timestamp":"..." }`

---

## 4. Auth (signup / login / OTP)

### OTP rules (auth + recovery)

| Rule | Value |
| --- | --- |
| Length | 6 digits |
| TTL | 2 minutes |
| Max wrong attempts | 3 → lock 5 minutes |
| Resend cooldown | 30 seconds |
| Max resends | 3 / session |

If 4Jawaly is not configured, OTP is logged in the **user-service** (or content-service for recovery) terminal: `OTP for +9665…: 123456`.

### Username available (old)

```bash
curl "http://localhost:3000/users/username/available?username=Murabaa-1837"
```

**200** `{ "available": true|false }`

### Sign up (old)

```bash
curl -X POST http://localhost:3000/auth/signup \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"+96651234567\",\"username\":\"Murabaa-1837\",\"acceptedTerms\":true}"
```

`username` optional → auto `user-####`. New users are normal (`isAdvertiser: false`).

**201** `{ sessionId, expiresAt, resendAvailableAt, attemptsRemaining }`

| Error | HTTP |
| --- | --- |
| `TERMS_REQUIRED` | 400 |
| `USERNAME_INVALID` | 400 |
| `USERNAME_TAKEN` | 409 |
| `PHONE_ALREADY_REGISTERED` | 409 (includes soft-deleted phones) |
| `OTP_LOCKED` | 429 |

### Log in (changed — `isActive`)

```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"+96651234567\"}"
```

**Active account**

```json
{
  "isActive": true,
  "sessionId": "uuid",
  "expiresAt": "...",
  "resendAvailableAt": "...",
  "attemptsRemaining": 3
}
```

**Soft-deleted account (no OTP session)**

```json
{ "isActive": false, "recoverable": true }
```

Frontend must **not** treat this as “phone doesn’t exist”. Unknown phones still return **404** `PHONE_NOT_REGISTERED`.

### Verify OTP (changed — `isActive` on response)

```bash
curl -X POST http://localhost:3000/auth/otp/verify \
  -H "Content-Type: application/json" \
  -d "{\"sessionId\":\"SESSION_ID\",\"code\":\"123456\"}"
```

**201**

```json
{
  "accessToken": "eyJ...",
  "isActive": true,
  "user": {
    "id": "uuid",
    "username": "Murabaa-1837",
    "phone": "+96651234567",
    "displayName": null,
    "city": null,
    "bio": null,
    "photoUrl": null,
    "isAdvertiser": false,
    "status": "ACTIVE"
  }
}
```

| Error | Notes |
| --- | --- |
| `OTP_INVALID` | + `attemptsRemaining` |
| `OTP_EXPIRED` | |
| `OTP_LOCKED` | + `lockedUntil` |
| `SESSION_NOT_FOUND` | |
| `ACCOUNT_INACTIVE` | Deactivated between start & verify |

### Resend OTP (old)

```bash
curl -X POST http://localhost:3000/auth/otp/resend \
  -H "Content-Type: application/json" \
  -d "{\"sessionId\":\"SESSION_ID\"}"
```

### Me / update / photo / logout (old)

```bash
curl http://localhost:3000/auth/me -H "Authorization: Bearer ACCESS_TOKEN"

curl -X PATCH http://localhost:3000/auth/me \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"displayName\":\"Mohammed Ahmed\",\"city\":\"Riyadh\",\"bio\":\"Hello\"}"

curl -X POST http://localhost:3000/auth/me/photo \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -F "photo=@./avatar.jpg"

curl -X POST http://localhost:3000/auth/logout \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

Photo URLs are relative — prefix with `http://localhost:3000`.

---

## 5. Soft-delete & restore

### Delete account (changed → soft)

```bash
curl -X DELETE http://localhost:3000/auth/account \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

**200**

```json
{
  "ok": true,
  "status": "INACTIVE",
  "role": "USER",
  "unpublishedPosts": false,
  "message": { "en": "Account deleted successfully", "ar": "تم حذف الحساب بنجاح" }
}
```

Advertiser example:

```json
{
  "ok": true,
  "status": "INACTIVE",
  "role": "ADVERTISER",
  "unpublishedPosts": true,
  "message": { "en": "Account deleted successfully", "ar": "تم حذف الحساب بنجاح" }
}
```

**Side effects**

- `status = INACTIVE`; JWT invalidated  
- Profile anonymized (`delete_user_*` / `delete_advertiser_*`)  
- Follows cleared  
- Advertiser published posts → `INACTIVE` (hidden from search) via content-service admin deactivate  

### Admin restore (new)

```bash
curl -X POST http://localhost:3000/admin/users/USER_ID/restore \
  -H "x-admin-key: metr-dev-admin-key" \
  -H "Content-Type: application/json" \
  -d "{}"
```

---

## 5b. Settings — Account Management (new · sp5)

Logged-in only. Password change is out of scope (OTP login only).

### Catalog (options + delete confirmation copy)

```bash
curl http://localhost:3000/auth/account \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

**200** (abridged)

```json
{
  "phone": "+9665…",
  "role": "USER",
  "options": [
    { "key": "changeMobile", "label": { "en": "Change Mobile Number", "ar": "تغيير رقم الجوال" } },
    { "key": "deleteAccount", "label": { "en": "Delete Account", "ar": "حذف الحساب" } }
  ],
  "deleteWarning": {
    "title": { "en": "Delete Account", "ar": "حذف الحساب" },
    "body": {
      "en": "Are you sure you want to delete your account? This action cannot be undone.",
      "ar": "هل أنت متأكد أنك تريد حذف حسابك؟ لا يمكن التراجع عن هذا الإجراء."
    },
    "retentionNotice": { "en": "…", "ar": "…" },
    "confirmLabel": { "en": "Yes, Delete", "ar": "نعم، احذف" },
    "cancelLabel": { "en": "Cancel", "ar": "إلغاء" }
  }
}
```

FE must show `deleteWarning` before calling `DELETE /auth/account`.

### Change mobile number (OTP)

```bash
# 1) Start OTP to the NEW number
curl -X POST http://localhost:3000/auth/account/phone \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"+966598765432\"}"

# 2) Verify (same OTP verify endpoint; purpose=change_phone)
curl -X POST http://localhost:3000/auth/otp/verify \
  -H "Content-Type: application/json" \
  -d "{\"sessionId\":\"SESSION_ID\",\"code\":\"123456\"}"
```

**200 (change phone)**

```json
{
  "ok": true,
  "phoneChanged": true,
  "user": { "id": "uuid", "phone": "+966598765432", "status": "ACTIVE" }
}
```

| Error | When |
| --- | --- |
| `PHONE_UNCHANGED` | New number equals current |
| `PHONE_ALREADY_REGISTERED` | Number taken (incl. soft-deleted) |
| `OTP_INVALID` / `OTP_EXPIRED` | Bad/expired code |
| `ACCOUNT_INACTIVE` | User deactivated mid-flow |

Resend uses existing `POST /auth/otp/resend`. JWT stays valid after a successful phone change.


Optional body: `{ "username": "new_name" }`.  
Ads stay inactive until republished. Recovery **contact ticket does not auto-restore**.

### Admin deactivate posts (new)

```bash
curl -X POST http://localhost:3001/admin/posts/advertisers/ADVERTISER_ID/deactivate \
  -H "x-admin-key: metr-dev-admin-key"
```

**200** `{ "ok": true, "deactivated": 1 }`

---

## 6. Follow advertisers (old)

Advertisers only (`isAdvertiser: true`). There is **no** public upgrade-to-advertiser API yet — set in DB for local testing.

```bash
curl "http://localhost:3000/users/search?q=ali&limit=20&offset=0" \
  -H "Authorization: Bearer ACCESS_TOKEN"

curl "http://localhost:3000/users/suggested?limit=20" \
  -H "Authorization: Bearer ACCESS_TOKEN"

curl http://localhost:3000/users/USER_ID \
  -H "Authorization: Bearer ACCESS_TOKEN"

curl "http://localhost:3000/users/USER_ID/followers?limit=20&offset=0" \
  -H "Authorization: Bearer ACCESS_TOKEN"

curl "http://localhost:3000/users/USER_ID/following?limit=20&offset=0" \
  -H "Authorization: Bearer ACCESS_TOKEN"

curl -X POST http://localhost:3000/users/ADVERTISER_ID/follow \
  -H "Authorization: Bearer ACCESS_TOKEN"

curl -X DELETE http://localhost:3000/users/ADVERTISER_ID/follow \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

Non-advertiser follow → **403** `FOLLOW_NOT_ALLOWED`.  
Pagination: `limit` default 20, max 50; `offset` default 0.

---

## 7. Advertiser posts (new)

All require JWT + `isAdvertiser`.

### Create draft → patch → license → media → publish

```bash
# 1) Draft
curl -X POST http://localhost:3001/posts \
  -H "Authorization: Bearer ACCESS_TOKEN"

# 2) Patch fields
curl -X PATCH http://localhost:3001/posts/POST_ID \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"goal\":\"REACH\",\"hasLicense\":true,\"licenseNumber\":\"512345356\",\"licenseIdType\":\"NATIONAL_ID\",\"propertyType\":\"villa\",\"adType\":\"sale\",\"cityId\":\"CITY_UUID\",\"street\":\"King Fahd Rd\",\"district\":\"Al-Worood\",\"areaSqm\":320,\"price\":1500000,\"propertyUse\":\"residential\",\"description\":\"Villa with garden in Riyadh\"}"

# 3) Validate license
curl -X POST http://localhost:3001/posts/POST_ID/license/validate \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"licenseNumber\":\"512345356\",\"licenseIdType\":\"NATIONAL_ID\"}"

# 4) Upload media (multipart)
curl -X POST http://localhost:3001/posts/POST_ID/media \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -F "file=@./cover.jpg"

# 5) Publish
curl -X POST http://localhost:3001/posts/POST_ID/publish \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

### Other post routes

```bash
curl http://localhost:3001/posts/me -H "Authorization: Bearer ACCESS_TOKEN"
curl http://localhost:3001/posts/POST_ID -H "Authorization: Bearer ACCESS_TOKEN"
curl -X DELETE http://localhost:3001/posts/POST_ID/media/MEDIA_ID \
  -H "Authorization: Bearer ACCESS_TOKEN"
curl -X POST http://localhost:3001/posts/POST_ID/files \
  -H "Authorization: Bearer ACCESS_TOKEN" -F "file=@./deed.pdf"
curl -X DELETE http://localhost:3001/posts/POST_ID/files/FILE_ID \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

**Key fields:** `goal` (`REACH`|`MAP`|`BROKERS`), license, `propertyType`, `adType`, `cityId`, location, `areaSqm`, `price`, rooms/services, `description`, `coverMediaId`.

**Common errors:** `POST_ADVERTISER_ONLY`, `POST_NOT_DRAFT`, `POST_FIELDS_REQUIRED`, `POST_LICENSE_INVALID`, `POST_DESCRIPTION_REQUIRED`, `POST_MEDIA_*`.

---

## 8. Search & listing feed (new)

Routing:

1. **Filter / tags / purpose** → Postgres (purpose maps to `post.adType`; OpenSearch until reindex)  
2. **Advertiser keyed** (`advertiserId` only) → store (Scylla → Postgres)  
3. **Free text** → OpenSearch → hydrate store → Postgres fallback  
4. Unified `/search?q=` also returns users + cities  

### Unified

```bash
curl "http://localhost:3001/search?q="
curl "http://localhost:3001/search?q=Riyadh&limit=20&offset=0"
curl "http://localhost:3001/search?q=garden"
```

**Shape**

```json
{
  "users": [{ "id": "uuid", "username": "...", "isAdvertiser": true }],
  "usersTotal": 0,
  "cities": [],
  "videos": [],
  "totalVideos": 0
}
```

### Cities autocomplete

```bash
curl "http://localhost:3001/search/cities?q=Riy"
```

### Videos (purpose required with type/city/price)

```bash
curl "http://localhost:3001/search/videos?purpose=BUY&cityId=CITY_UUID&type=villa&minPrice=1000000&maxPrice=2000000&limit=20"
curl "http://localhost:3001/search/videos?purpose=RENT&type=apartment"
curl "http://localhost:3001/search/videos?advertiserId=USER_UUID"
```

| Error | When |
| --- | --- |
| `FILTER_PURPOSE_REQUIRED` | type/city/price without `purpose` |
| `FILTER_PURPOSE_INVALID` | not `RENT`/`BUY` |
| `FILTER_PRICE_INVALID` | bad range / negative |

### Detail

```bash
curl http://localhost:3001/search/videos/VIDEO_OR_POST_ID
```

**Card / feed item (engagement fields included)**

```json
{
  "videoId": "uuid",
  "postId": "uuid",
  "title": "...",
  "thumbnailUrl": "/uploads/...",
  "cityId": "uuid",
  "city": "Riyadh",
  "cityAr": "الرياض",
  "district": "Al-Worood",
  "price": 1500000,
  "propertyType": "villa",
  "advertiserId": "uuid",
  "advertiserUsername": "user-1234",
  "likeCount": 12,
  "commentCount": 3,
  "tags": [],
  "purpose": "BUY"
}
```

Detail also includes `description`, `media[]`, `publishedAt`, `status`.  
Inactive listings → **404** `POST_NOT_FOUND`.

---

## 8b. Search by Tags (new · sp3)

```bash
# Tag suggest
curl "http://localhost:3001/search/tags?q=vil"

# Set tags on draft (max 10)
curl -X PATCH http://localhost:3001/posts/POST_ID/tags \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"tags\":[\"Villa\",\"Garden\",\"Pool\"]}"

# Search ANY / ALL
curl "http://localhost:3001/search/videos?tags=villa,garden&tagMode=ANY&sort=newest"
curl "http://localhost:3001/search/videos?purpose=BUY&tags=villa&tagMode=ALL&cityId=CITY_UUID&minPrice=1000000&maxPrice=2000000"
```

Response includes `tags` chips, `tagMode`, `sort`. Combining tags with city/price requires `purpose`.

---

## 8c. Timeline — TikTok feed (new · sp2)

```bash
# Filter modal catalog (guest OK)
curl http://localhost:3001/timeline/filters

# Public tab (guest OK)
curl "http://localhost:3001/timeline?tab=public&limit=10&offset=0"
curl "http://localhost:3001/timeline/public"

# Following tab (JWT)
curl "http://localhost:3001/timeline?tab=following" \
  -H "Authorization: Bearer ACCESS_TOKEN"
curl "http://localhost:3001/timeline/following" \
  -H "Authorization: Bearer ACCESS_TOKEN"

# With Rent/Buy filters
curl "http://localhost:3001/timeline?purpose=RENT&type=apartment&cityId=CITY_UUID&minPrice=1000&maxPrice=5000"
```

**Page shape:** `items[]`, `hasMore`, `nextOffset`, `preloadAt` (7), `pageSizeHint` (10), `filters` echo for chips, bilingual `empty` when no results.

| Error | When |
| --- | --- |
| `TIMELINE_TAB_INVALID` | bad tab |
| `TIMELINE_LOGIN_REQUIRED` | following without JWT |
| `FILTER_PURPOSE_REQUIRED` | optional filters without purpose |

Filter persistence is **client-side** until cleared.

---

## 8d. Filter Rent / Buy (new · sp2)

Purpose maps to stored `adType`:

| Purpose | `adType` values |
| --- | --- |
| `RENT` | `rent`, `for_rent`, `for-rent` |
| `BUY` | `sale`, `buy`, `sell`, `for_sale`, `for-sale` |

Optional: `type` (`apartment|villa|studio|land|commercial`), `cityId`, `minPrice`, `maxPrice`.

```bash
curl http://localhost:3001/timeline/filters
curl "http://localhost:3001/timeline?purpose=BUY&type=villa"
curl "http://localhost:3001/search/videos?purpose=RENT&type=apartment&cityId=CITY_UUID"
```

Empty results → localized empty (`No listings found for your criteria` / Arabic).

---

## 9. Video comments (new)

`videoId` = published post UUID. Replies are **one level only** (reply-to-reply → `COMMENT_REPLY_DEPTH`).

```bash
# List (guest OK; JWT fills myReaction)
curl "http://localhost:3001/videos/VIDEO_ID/comments?limit=20&offset=0"

# Create root
curl -X POST http://localhost:3001/videos/VIDEO_ID/comments \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"body\":\"Nice listing\"}"

# Reply
curl -X POST http://localhost:3001/videos/VIDEO_ID/comments \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"body\":\"Thanks!\",\"parentId\":\"COMMENT_ID\"}"

# Reaction
curl -X PUT http://localhost:3001/videos/VIDEO_ID/comments/COMMENT_ID/reactions \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"type\":\"LOVE\"}"

# Clear reaction
curl -X DELETE http://localhost:3001/videos/VIDEO_ID/comments/COMMENT_ID/reactions \
  -H "Authorization: Bearer ACCESS_TOKEN"

# Soft-delete own comment
curl -X DELETE http://localhost:3001/videos/VIDEO_ID/comments/COMMENT_ID \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

**Reaction types:** `LIKE` | `LOVE` | `LAUGH` | `WOW` | `SAD`

**List item shape**

```json
{
  "id": "uuid",
  "videoId": "uuid",
  "parentId": null,
  "body": "...",
  "createdAt": "...",
  "author": {
    "id": "uuid",
    "username": "...",
    "displayName": null,
    "photoUrl": null,
    "isDeleted": false
  },
  "replyCount": 1,
  "reactionCounts": { "LIKE": 0, "LOVE": 1, "LAUGH": 0, "WOW": 0, "SAD": 0 },
  "myReaction": "LOVE",
  "replies": []
}
```

Inactive authors show as `Deleted User` / `Deleted Advertiser` with `isDeleted: true`.

| Error | When |
| --- | --- |
| `COMMENT_EMPTY` | blank body |
| `COMMENT_TOO_LONG` | >500 |
| `COMMENT_PROFANITY` | blocked words |
| `COMMENT_REPLY_DEPTH` | reply to a reply |
| `COMMENT_RATE_LIMITED` | >10 creates / min |
| `COMMENT_FORBIDDEN` | delete not owner |

Engagement is dual-written to Scylla when configured; Postgres remains canonical.

---

## 10. Video likes (new)

```bash
# Status (guest → liked:false)
curl http://localhost:3001/videos/VIDEO_ID/likes

# Like (idempotent)
curl -X POST http://localhost:3001/videos/VIDEO_ID/likes \
  -H "Authorization: Bearer ACCESS_TOKEN"

# Unlike
curl -X DELETE http://localhost:3001/videos/VIDEO_ID/likes \
  -H "Authorization: Bearer ACCESS_TOKEN"

# Toggle
curl -X PUT http://localhost:3001/videos/VIDEO_ID/likes/toggle \
  -H "Authorization: Bearer ACCESS_TOKEN"

# Liked tab
curl "http://localhost:3001/videos/liked?limit=20&offset=0" \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

**Status / mutate response:** `{ "videoId", "liked", "likeCount" }`  
**Rate limit:** `LIKE_RATE_LIMITED` (30 creates / min).

---

## 11. Report video + My Reports (new · sp3)

```bash
curl http://localhost:3001/videos/report-categories

curl -X POST http://localhost:3001/videos/VIDEO_ID/reports \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"category\":\"INAPPROPRIATE\"}"

# OTHER requires message
curl -X POST http://localhost:3001/videos/VIDEO_ID/reports \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"category\":\"OTHER\",\"message\":\"Misleading price\"}"

# My Reports (Settings) — JWT
curl "http://localhost:3001/videos/reports/me?limit=20&offset=0" \
  -H "Authorization: Bearer ACCESS_TOKEN"

# Admin queue
curl "http://localhost:3001/admin/video-reports?limit=50&offset=0" \
  -H "x-admin-key: metr-dev-admin-key"
```

**Categories:** `SPAM_MISLEADING` · `INAPPROPRIATE` · `FRAUD_SCAM` · `OTHER`  
**My Reports status:** `PENDING` | `RESOLVED` (and related admin states).

| Error | When |
| --- | --- |
| `REPORT_OTHER_DETAILS_REQUIRED` | OTHER without message |
| `REPORT_ALREADY_EXISTS` | duplicate for same user/video |
| `REPORT_RATE_LIMITED` | >5 / min |

Success thank-you is bilingual in `message.en` / `message.ar`.

---

## 12. Public CMS (old)

```bash
curl http://localhost:3001/about
curl http://localhost:3001/help
curl http://localhost:3001/version
curl http://localhost:3001/languages
```

Language **choice is device-local** — catalog only from API.

---

## 13. Contact Us & guest account recovery (old)

Recovery is **manual support intake**. OTP proves phone ownership; ticket type `ACCOUNT_RECOVERY`. Restore is still **admin** on user-service.

```bash
curl http://localhost:3001/contact/types

curl -X POST http://localhost:3001/contact/recovery/otp/start \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"+96651234567\"}"

curl -X POST http://localhost:3001/contact/recovery/otp/verify \
  -H "Content-Type: application/json" \
  -d "{\"sessionId\":\"SESSION_ID\",\"code\":\"123456\"}"

curl -X POST http://localhost:3001/contact/recovery/otp/resend \
  -H "Content-Type: application/json" \
  -d "{\"sessionId\":\"SESSION_ID\"}"

curl -X POST http://localhost:3001/contact \
  -H "Content-Type: application/json" \
  -d "{\"type\":\"ACCOUNT_RECOVERY\",\"phone\":\"+96651234567\",\"sessionId\":\"SESSION_ID\",\"message\":\"I deleted my account by mistake and want it back please.\",\"acceptedPrivacy\":true}"
```

**201** `{ id, message: {en,ar}, followUp: {en,ar} }`

| Error | When |
| --- | --- |
| `RECOVERY_OTP_REQUIRED` | missing session |
| `RECOVERY_OTP_NOT_VERIFIED` | not verified / phone mismatch |
| `CONTACT_RATE_LIMITED` | >3 / 15 min |

---

## 14. Admin CMS (old)

All require `x-admin-key`. Pattern: `GET /` · `GET /:id` · `POST /` · `PATCH /:id` · `DELETE /:id`

| Prefix | Resource |
| --- | --- |
| `/admin/about` | About pages |
| `/admin/help-pages` | Help page shells |
| `/admin/help-categories` | Categories |
| `/admin/help-items` | Q&A items |
| `/admin/versions` | App versions |
| `/admin/language-pages` | Language page chrome |
| `/admin/languages` | Language options |
| `/admin/contact-types` | Contact type codes |

```bash
curl http://localhost:3001/admin/about -H "x-admin-key: metr-dev-admin-key"
```

---

## 15. Local smoke / QA

| Script | Covers |
| --- | --- |
| `user-service/scripts/auth-isactive-smoke.ps1` | Soft-delete login UX |
| `user-service/scripts/account-management-smoke.ps1` | Change mobile + delete warning |
| `content-service/scripts/comments-reports-smoke.ps1` | Comments + reports |
| `content-service/scripts/tags-search-smoke.ps1` | Tags suggest / ANY / ALL |
| `content-service/scripts/filter-purpose-smoke.ps1` | Rent/Buy timeline + search filters |
| `content-service/scripts/extensive-smoke.ps1` | Publish + search routing |
| `content-service/scripts/full-local-smoke.ps1` | End-to-end core features |

Unit tests (30 Nov 2026): `user-service` **52** · `content-service` **88** — all smoke scripts **PASS**.

**Note:** With empty Scylla `CONTACT_POINTS`, engagement sync no-ops; Postgres is still correct for API responses. OpenSearch DNS failure falls back to Postgres text index.

---

## 16. Not implemented (do not call)

- Public upgrade-to-advertiser API (`isAdvertiser` is DB/admin for now)  
- Automated restore from recovery ticket (admin restore only)  
- Following **posts** feed (Following **timeline** tab exists)  
- Change-mobile **CAPTCHA** (OTP change-mobile is live)

---

## 17. Related files

| File | Purpose |
| --- | --- |
| `docs/Metr-API-Routes.json` | Machine-readable old/new/changed routes |
| `docs/Metr-Application-Features.md` / `.html` / `.pdf` | This guide |
| `docs/Metr-Frontend-API-Guide.md` | Earlier frontend contract (Sep 2026) |
| `docs/Metr-Soft-Delete-Account-Guide.md` | Soft-delete deep dive |
| `docs/Metr-Recent-Changes.md` | Oct 2026 delta note |
| `postman/Metr-API.postman_collection.json` | Postman collection (all routes) |

---

*End of Metr Application Features — 30 November 2026*
