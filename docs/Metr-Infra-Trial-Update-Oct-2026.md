# Metr Backend Update - Scylla Cloud & Amazon OpenSearch Trials

**Date:** 29 October 2026  
**Audience:** client / stakeholders / engineering  
**Services:** `content-service` (NestJS, port 3001)  
**Related docs:** `Metr-Scylla-OpenSearch-Pricing.pdf` (pricing & recommendations)

---

## 1. Goal

Validate the two data layers we need for **city / listing search** before committing to production spend:

| Layer | Product | Role |
| --- | --- | --- |
| Fast listing store | **ScyllaDB Cloud** (trial) | Store published video/listing rows for fast reads |
| Search index | **Amazon OpenSearch Service** (Free Tier) | City / keyword search → return IDs → hydrate from Scylla or Postgres |

App flow (simplified): **publish → index in OpenSearch → store feed row in Scylla → search returns IDs → hydrate full objects**.

---

## 2. ScyllaDB Cloud - what we did

### Setup
- Created a **Scylla Cloud free-trial** cluster (**blazing-apollo**).
- Updated Nest `content-service` to support Cloud connection settings:
  - Contact points / hosts  
  - Username & password  
  - TLS / SSL  
  - Port & replication factor  
  - Keyspace (`metr`)
- Env vars follow the `SCYLLA_*` pattern (credentials stay in `.env`, not in git).

### Tests run
| Test | Result |
| --- | --- |
| TCP / driver connect to Cloud | **Pass** |
| Authenticate with Cloud user | **Pass** |
| Use / create keyspace `metr` | **Pass** |
| Upsert video/listing row | **Pass** |
| List / read rows | **Pass** |
| Delete row | **Pass** |

Smoke scripts used locally (examples): `test-scylla-cloud.mjs` / `test-scylla-store.mjs` against the Nest Scylla store path.

### Outcome
- **Scylla Cloud works** with our Nest integration for the trial cluster.
- Suitable for **driver / TLS / CQL validation**.
- Trial should be **closed when evaluation is finished** so it does not convert to paid usage unexpectedly.
- Credentials should be **rotated** after sharing / trial end.

---

## 3. Amazon OpenSearch Service - what we did

### Setup (AWS Free Tier-shaped domain)
Avoided **Easy create** (Observability / extras that leave Free Tier). Used **Standard create** with:

| Setting | Value |
| --- | --- |
| Domain name | `metr-search-dev` |
| Engine | OpenSearch **3.7** |
| Region | **ap-south-1** (Mumbai) - Free Tier test region |
| Topology | **1-AZ without standby** |
| Data nodes | **1 × t3.small.search** |
| Storage | **10 GiB GP3** |
| Network | Public, IPv4 |
| Access | Fine-grained access control + master user (`metr_opensearch`) |
| Encryption | HTTPS, node-to-node, encryption at rest (required with FGAC) |
| Domain access policy | **Only use fine-grained access control** (not “deny all”) |

### App wiring
- Pointed `content-service` at the domain endpoint via:
  - `ELASTICSEARCH_NODE` (HTTPS domain endpoint)  
  - `ELASTICSEARCH_USERNAME` / `ELASTICSEARCH_PASSWORD` (master user)  
  - `ELASTICSEARCH_INDEX=metr_videos`
- Replaced `@elastic/elasticsearch` with **`@opensearch-project/opensearch`** - the Elasticsearch 8 client **rejects** OpenSearch (“unknown product”).
- Index mappings for city search fields (cityId, city names EN/AR, title, status, publishedAt, etc.).

### Tests run
| Test | Result |
| --- | --- |
| HTTPS + basic auth to domain root | **Pass** (confirmed working master password) |
| Cluster info (OpenSearch 3.7) | **Pass** |
| Create index `metr_videos` | **Pass** |
| Index a smoke document | **Pass** |
| Search by title (e.g. match “Riyadh”) | **Pass** (1 hit) |
| Delete smoke document | **Pass** |
| Nest build | **Pass** |
| Search unit tests (`search.service.spec.ts`) | **Pass** (3/3) |

### Outcome
- **OpenSearch Free Tier domain is live and reachable** from our stack.
- Nest search module can create/use the `metr_videos` index with FGAC master-user auth.
- Next step for product use: run the app against real publish → index → `/search` city flows end-to-end.

---

## 4. Pricing & recommendation (summary)

Full detail and tables: **`docs/Metr-Scylla-OpenSearch-Pricing.pdf`**.

| Topic | Recommendation for Metr (Saudi) |
| --- | --- |
| **Scylla near-term** | Prefer **EC2 in a Middle East region** (or Postgres-only if volume is tiny). Use Cloud **trial only** to validate. Managed Scylla Cloud often lands around **~$20k/year** entry-level - early for MVP. |
| **Search** | Prefer **Amazon OpenSearch** in the **same** region as the app. Free Tier for eval; small production domains are typically **hundreds $/month**, not tens of thousands. |
| **Region** | Mumbai is fine for this Free Tier experiment. For Saudi latency / residency, plan **Bahrain (`me-south-1`) / UAE (`me-central-1`)**, then **Saudi Region (`me-central-2`)** when compliance requires in-Kingdom data. |
| **Trials** | Close Scylla Cloud trial when done; keep OpenSearch within Free Tier limits (1× `t3.small.search`, ≤10 GB, single-AZ). |

---

## 5. Also delivered this period (product context)

- **Add Post** backend (posts / media / files)  
- **Search by city** APIs (cities EN/AR, `cityId`, index → hydrate Scylla/Postgres)  
- Soft-delete **guide** shared earlier (implementation still pending)  
- **Profile Settings** still deferred  

---

## 6. Next steps

1. End-to-end: publish a post → confirm OpenSearch index + Scylla row → hit city search API  
2. Tear down / close **Scylla Cloud** trial when finished; rotate passwords  
3. Decide production region (ME vs stay on Mumbai for staging only)  
4. Profile Settings / soft-delete code when prioritized  

---

## 7. Attachments to share

1. **This update** - `Metr-Infra-Trial-Update-Oct-2026.md` / `.pdf`  
2. **Pricing & recommendations** - `Metr-Scylla-OpenSearch-Pricing.pdf`  
3. Optional shorter weekly note - `Metr-Weekly-Update-Oct-2026.pdf`  

---

*Credentials are not included in this document. Domain endpoint and master user live in local `.env` only.*
