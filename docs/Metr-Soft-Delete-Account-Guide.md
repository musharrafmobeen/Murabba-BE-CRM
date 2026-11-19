# Soft Delete Account — Normal User & Advertiser (sp5)

**Audience:** frontend, QA, backend  
**Date:** 5 October 2026  
**Base URL (user-service):** `http://localhost:3000`  
**Related:** content-service recovery OTP (`:3001`) for support tickets only  

**Status note:** Soft delete is implemented. `DELETE /auth/account` sets `INACTIVE` (does not remove the row). Recovery ticket remains support intake; restore is admin `POST /admin/users/:id/restore`.

Errors stay bilingual:

```json
{ "error": "CODE", "message": { "en": "...", "ar": "..." } }
```

---

## Overview

| | Normal User | Advertiser (`isAdvertiser: true`) |
| --- | --- | --- |
| Delete type | Soft | Soft + unpublish ads |
| Status | `ACTIVE` → `INACTIVE` | `ACTIVE` → `INACTIVE` |
| Public label | Deleted User / `delete_user_{n}` | Deleted Advertiser |
| Login after delete | `isActive: false` + recoverable | `isActive: false` + recoverable until restore |
| Follows | Removed | Removed (not auto-restored) |
| Posts/ads | N/A (no ads) | All posts → `INACTIVE` (hidden) |
| Recovery | Support + **admin** only | Recover Account ticket → Nafath + **new FAL** (REGA); ads stay inactive until republish |

Same client entry point for both roles:

```http
DELETE /auth/account
Authorization: Bearer <accessToken>
```

Server branches on `isAdvertiser`.

---

## Shared: initiate delete (both roles)

### UI (frontend)

1. Settings → Account Management → Delete Account  
2. Confirmation (copy differs by role — see below)  
3. On success → clear token → splash / login  

### API

```bash
curl -X DELETE http://localhost:3000/auth/account \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

**200 (target)**

```json
{
  "ok": true,
  "status": "INACTIVE",
  "role": "USER"
}
```

or for advertiser:

```json
{
  "ok": true,
  "status": "INACTIVE",
  "role": "ADVERTISER",
  "unpublishedPosts": true
}
```

**Side effects (both)**

- `user.status = INACTIVE`  
- JWT invalidated (`tokenVersion` bump / sessions revoked)  
- Profile anonymized (see per-role)  
- All follow rows removed (as follower and as following)  
- User removed from search / suggested / followable discovery  
- Deletion audit log: `userId`, timestamp, role, reason  

**After delete, same token must fail:**

```bash
curl http://localhost:3000/auth/me \
  -H "Authorization: Bearer OLD_ACCESS_TOKEN"
# → 401
```

---

## Feature 1 — Normal User soft delete

### Confirmation copy (EN / AR)

| EN | AR |
| --- | --- |
| Delete Account | حذف الحساب |
| Are you sure you want to delete your account? | هل أنت متأكد أنك تريد حذف حسابك؟ |
| Your account has been deleted. | تم حذف حسابك. |
| Deleted User | مستخدم محذوف |

### What the backend does

1. `status` → `INACTIVE`  
2. Username → `delete_user_{unique_random_number}` (e.g. `delete_user_849201`)  
3. Clear `displayName`, `city`, `bio`  
4. Remove profile photo (serve default avatar on client when `photoUrl` is null)  
5. Delete all follows involving this user  
6. Keep likes/comments in DB for feed continuity (when those features exist); public author = **Deleted User**  
7. Reports kept for audit, anonymized in UI  

### Login after delete (normal)

Deactivated accounts are **not** treated as unknown. Login returns `isActive: false` so the app can open Recover Account.

```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"+96651234567\"}"
```

**200 — inactive (target)**

```json
{
  "isActive": false,
  "recoverable": true
}
```

**200 — active (for comparison)**

```json
{
  "isActive": true,
  "sessionId": "...",
  "expiresAt": "...",
  "resendAvailableAt": "...",
  "attemptsRemaining": 5
}
```

Frontend: branch on `isActive`. Do **not** show “User no longer exists.” Unknown phones still use `404 PHONE_NOT_REGISTERED`.

### Recovery (normal)

- Guest **Recover Account** Contact Us ticket is for **support intake only**  
- Restore is **admin-managed** (not automatic OTP restore)  
- If old username taken on restore → user must pick a new username (AC 5)

Support ticket (existing content-service):

```bash
# 1) OTP
curl -X POST http://localhost:3001/contact/recovery/otp/start \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"+96651234567\"}"

curl -X POST http://localhost:3001/contact/recovery/otp/verify \
  -H "Content-Type: application/json" \
  -d "{\"sessionId\":\"SESSION_ID\",\"code\":\"123456\"}"

# 2) Ticket for support/admin
curl -X POST http://localhost:3001/contact \
  -H "Content-Type: application/json" \
  -d "{\"type\":\"ACCOUNT_RECOVERY\",\"phone\":\"+96651234567\",\"sessionId\":\"SESSION_ID\",\"message\":\"Please restore my deleted normal-user account.\",\"acceptedPrivacy\":true}"
```

**Admin restore (target — not public app API)**

```bash
curl -X POST http://localhost:3000/admin/users/USER_ID/restore \
  -H "x-admin-key: ADMIN_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"Murabaa-1837\"}"
```

- Sets `status = ACTIVE`  
- Restores profile fields from secure backup **or** requires new username if conflict  
- Re-links historical likes/comments identity when those systems exist  

---

## Feature 2 — Advertiser soft delete + unpublish posts

### Confirmation copy (EN / AR)

| EN | AR |
| --- | --- |
| Delete Account | حذف الحساب |
| Deleting your account will unpublish all your listings and disable your advertiser profile. | … |
| Your account has been deleted. All listings have been removed. | تم حذف حسابك. |
| Deleted Advertiser | معلن محذوف (or product string **Deleted Advertiser**) |

Ticket also allows UI string **Deleted User** in some copy tables; for advertiser historical attribution use **Deleted Advertiser**.

### What the backend does

**A) Account & access**

- `status` → `INACTIVE`  
- Revoke all sessions / bump `tokenVersion`  
- No advertiser features until restored  

**B) Ads & compliance** (posts service — when available)

```text
FOR each post of this advertiser:
  post.status = INACTIVE
```

- Hidden from feeds, search, maps  
- Ad License / FAL numbers **kept in DB**, **not** returned on public APIs  
- Deal / contact CTAs disabled  

**Target posts curl (posts service — not shipped yet):**

```bash
# Internal / admin verification after delete
curl "http://localhost:3002/admin/posts?advertiserId=USER_ID&status=INACTIVE" \
  -H "x-admin-key: ADMIN_KEY"
```

**C) Profile & identity**

- Non-discoverable (search/suggested/follow)  
- Where still referenced historically: display **Deleted Advertiser** + default avatar  
- Username anonymized (e.g. `delete_advertiser_{n}` or masked field — product choice; public UI label is “Deleted Advertiser”)  
- Clear public PII (bio, city, photo)  
- Remove **all** follower relations to this advertiser  

**D) Activity**

- Comments/likes remain; author shown as Deleted Advertiser  
- Reports retained for moderation  
- Compliance audit: fal_license_id, ad_license_ids, timestamps  

### Login after delete (advertiser)

Same as normal until recovery completes:

```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"+96651234567\"}"
# → 200 { "isActive": false, "recoverable": true }
```

### Recovery (advertiser) — multi-step

1. Submit Recover Account ticket (content-service) — same curls as normal  
2. **Nafath** identity re-verification (external — not in user-service yet)  
3. **New FAL** validation via **REGA** (do **not** reuse old FAL as valid)  
4. Admin / system sets `user.status = ACTIVE`  
5. Posts remain `INACTIVE` until each Ad License re-validated and advertiser **republishes**  
6. Followers **not** auto-restored  
7. Comments/likes re-linked to advertiser identity  

```bash
# Support intake (existing)
curl -X POST http://localhost:3001/contact/recovery/otp/start \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"+96659876543\"}"

curl -X POST http://localhost:3001/contact \
  -H "Content-Type: application/json" \
  -d "{\"type\":\"ACCOUNT_RECOVERY\",\"phone\":\"+96659876543\",\"sessionId\":\"SESSION_ID\",\"message\":\"Advertiser account recovery — FAL revalidation needed.\",\"acceptedPrivacy\":true}"
```

**Admin restore account only (target)**

```bash
curl -X POST http://localhost:3000/admin/users/USER_ID/restore \
  -H "x-admin-key: ADMIN_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"nafathVerified\":true,\"falLicenseId\":\"NEW_FAL_ID\",\"falValidated\":true}"
```

**Republish one listing after Ad License OK (posts service — target)**

```bash
curl -X POST http://localhost:3002/posts/POST_ID/republish \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"adLicenseId\":\"REVALIDATED_AD_LICENSE\"}"
```

---

## Discoverability after delete (both)

These must **not** return inactive users:

```bash
curl "http://localhost:3000/users/search?q=ali" \
  -H "Authorization: Bearer ACCESS_TOKEN"

curl "http://localhost:3000/users/suggested" \
  -H "Authorization: Bearer ACCESS_TOKEN"

curl http://localhost:3000/users/DELETED_USER_ID \
  -H "Authorization: Bearer ACCESS_TOKEN"
# → 404 USER_NOT_FOUND (target)
```

Follow attempts on deleted accounts:

```bash
curl -X POST http://localhost:3000/users/DELETED_USER_ID/follow \
  -H "Authorization: Bearer ACCESS_TOKEN"
# → 404 USER_NOT_FOUND or 403 FOLLOW_NOT_ALLOWED
```

---

## Public feed masking (when likes/comments/posts exist)

| Role | Display name | Avatar |
| --- | --- | --- |
| Deleted normal | Deleted User | Default |
| Deleted advertiser | Deleted Advertiser | Default |

Payload hint for clients (target on author objects):

```json
{
  "id": null,
  "username": null,
  "displayName": "Deleted User",
  "photoUrl": null,
  "isDeleted": true,
  "isAdvertiser": false
}
```

or `"displayName": "Deleted Advertiser", "isAdvertiser": true` for marketers.

---

## Acceptance checklist

### Normal User

- [ ] Confirm delete → `INACTIVE`, username `delete_user_{n}`, PII cleared  
- [ ] Token dead; login → not registered / user no longer exists  
- [ ] Not in search/suggested; follows gone  
- [ ] Feed attributions show Deleted User (when feeds exist)  
- [ ] Audit log written  
- [ ] Recovery only via support/admin  

### Advertiser

- [ ] Confirm delete → `INACTIVE`, sessions revoked  
- [ ] All ads `INACTIVE` / hidden; licenses stored not public  
- [ ] Deleted Advertiser masking; followers detached  
- [ ] Recovery requires Nafath + new FAL; ads stay hidden until republish  
- [ ] Audit trail for REGA  

---

## Out of scope / dependencies

| Dependency | Needed for |
| --- | --- |
| Posts / ads service | Unpublish & republish advertiser listings |
| Nafath + REGA APIs | Advertiser recovery compliance |
| Likes / comments APIs | Feed masking strings |
| Admin auth (`x-admin-key` or IAM) | Manual restore endpoints |

---

## Current vs target (quick)

| Action | Current (shipped) | Target (these tickets) |
| --- | --- | --- |
| `DELETE /auth/account` | Hard delete row | Soft `INACTIVE` + anonymize (+ unpublish if advertiser) |
| Login deleted phone | `PHONE_NOT_REGISTERED` (row gone) | `200` + `isActive: false` + `recoverable: true` |
| Posts | N/A | Advertiser posts unpublished |
| Admin restore | None | Support/admin (+ FAL/Nafath for advertiser) |

---

## Curl cheat sheet

```bash
# Delete (logged-in normal or advertiser)
curl -X DELETE http://localhost:3000/auth/account \
  -H "Authorization: Bearer ACCESS_TOKEN"

# Prove session dead
curl http://localhost:3000/auth/me -H "Authorization: Bearer ACCESS_TOKEN"

# Login attempt after delete
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"+96651234567\"}"

# Support recovery ticket (does not auto-restore)
curl -X POST http://localhost:3001/contact/recovery/otp/start \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"+96651234567\"}"
curl -X POST http://localhost:3001/contact/recovery/otp/verify \
  -H "Content-Type: application/json" \
  -d "{\"sessionId\":\"SESSION_ID\",\"code\":\"123456\"}"
curl -X POST http://localhost:3001/contact \
  -H "Content-Type: application/json" \
  -d "{\"type\":\"ACCOUNT_RECOVERY\",\"phone\":\"+96651234567\",\"sessionId\":\"SESSION_ID\",\"message\":\"Please restore my account.\",\"acceptedPrivacy\":true}"
```
