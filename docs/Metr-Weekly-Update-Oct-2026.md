# Metr Backend - Weekly Update (late October 2026)

**From:** Backend  
**Services:** `user-service` (:3000) · `content-service` (:3001)  
**Branch context:** `feat/user-and-content-services`

---

## Summary

This week we advanced **posting + city search**, wired **Scylla Cloud**, and started an **Amazon OpenSearch Free Tier** domain for the Saudi client stack. Soft-delete remains documented; Profile Settings is still deferred.

---

## Product / API

1. **Add Post (backend)** - posts / media / files flows aligned with the posting screens (wizard vs ticket scope).  
2. **Search by city** - cities (EN/AR), `cityId` on posts, search APIs: index → hydrate from Scylla or Postgres.  
3. **Publish sync path** - ES/OpenSearch-style index then Scylla/Postgres hydrate (`videoId` = `post.id`).  
4. **Postman** - Search folder + existing collection updated for local testing.  
5. **Soft-delete** - FE/API guide PDF already shared; implementation still pending (`ACTIVE` → `INACTIVE`).  
6. **Profile Settings** - Figma reviewed earlier; **not started** this week.

---

## Infrastructure trials (client-facing)

### ScyllaDB Cloud

- Created / used trial cluster **blazing-apollo**.  
- Updated Nest for Cloud auth (username/password, TLS/SSL, contact points, RF).  
- **Tested:** connect → keyspace `metr` → upsert / list / delete OK.  
- **Note:** Scylla Cloud free trial is separate from AWS EC2 credits. Close the trial when evaluation is done.

### Amazon OpenSearch Service

- Avoided **Easy create** (Observability / extras → paid).  
- Provisioned Free Tier-shaped domain: **1 × t3.small.search**, **10 GiB**, **1-AZ**, **Public**, FGAC master user, encryption on.  
- Domain create takes ~10-15 minutes; next step is wire Nest to the endpoint and smoke-test search.

---

## Pricing / architecture recommendation (short)

Full detail: **`docs/Metr-Scylla-OpenSearch-Pricing.md`** / **`.pdf`**.

| Topic | Recommendation |
| --- | --- |
| Scylla near-term | Prefer **EC2 in ME region** (or Postgres-only if volume is tiny). Cloud trial for validation only - managed Cloud can land ~**$20k/year** entry-level. |
| Search | Prefer **Amazon OpenSearch** same region; Free Tier for eval; cheap to grow vs Scylla Cloud. |
| Region | Bahrain/UAE for MVP latency; plan **Saudi Region (`me-central-2`)** for residency. |

---

## Next

- [ ] Wire content-service to OpenSearch endpoint + master user; smoke-test city search  
- [ ] Tear down / close Scylla Cloud trial when finished; rotate passwords  
- [ ] Profile Settings (if prioritized)  
- [ ] Soft-delete implementation  
- [ ] Push/review posts + search work on the feature branch  

---

Thanks
