# Metr - ScyllaDB & OpenSearch Pricing & Recommendations

**Audience:** client / stakeholders / engineering  
**Date:** 29 October 2026  
**Context:** Saudi-facing Metr app - NestJS (`user-service`, `content-service`), search-by-city / feed hydration  
**Status:** Scylla Cloud trial cluster tested; Amazon OpenSearch Free Tier domain provisioned  

Prices below are **public list / third-party aggregators (USD)**, approximate, and **exclude VAT/taxes**. Always confirm with [Scylla calculator](https://calculator.scylladb.com/), [AWS OpenSearch pricing](https://aws.amazon.com/opensearch-service/pricing/), and a formal quote before budgeting production.

---

## 1. What each system does in Metr

| Layer | Product | Role in Metr |
| --- | --- | --- |
| Primary app DB | PostgreSQL | Users, posts metadata, cities, auth, CMS |
| Fast feed / listing store | **ScyllaDB** (Cassandra-compatible) | Published video/listing rows for fast reads after search |
| Search index | **Amazon OpenSearch Service** | City / keyword search → returns IDs → hydrate from Scylla or Postgres |

**Data flow (simplified):** publish post → write Postgres → sync/index OpenSearch → store feed row in Scylla → search returns IDs → app hydrates full objects.

---

## 2. What we set up and tested (this period)

### ScyllaDB Cloud

| Item | Detail |
| --- | --- |
| Cluster | Trial cluster (**blazing-apollo**) |
| Auth | Username / password + TLS (NTS) |
| App work | Nest `SCYLLA_*` env (contact points, auth, SSL, port, RF); connect smoke test |
| Result | Connected OK; keyspace `metr`; upsert / list / delete video rows OK |
| Next | Close trial when done to avoid paid conversion; keep credentials out of git |

### Amazon OpenSearch Service (Free Tier)

| Item | Detail |
| --- | --- |
| Engine | OpenSearch **3.7** |
| Topology | **1-AZ without standby**, **1 × t3.small.search**, **10 GiB GP3** |
| Network | Public, IPv4 |
| Security | Fine-grained access control + master user; HTTPS, node-to-node, encryption at rest |
| Access policy | Domain open at policy level; **FGAC** enforces auth (not “deny all”) |
| Cost intent | Stay inside **AWS Free Tier** while the account qualifies |

---

## 3. Scylla options - comparison

### A) Local Docker

- **Use:** developer machines only  
- **Cost:** free  
- **Not for:** staging / production / Saudi end users  

### B) Scylla on AWS EC2 (self-managed)

- We run Scylla on EC2 (`i3` / `i4i` recommended - local NVMe)  
- Nest already supports contact points, DC, keyspace, auth/TLS  
- **Pros:** much cheaper; same AWS account/VPC as the app  
- **Cons:** we own backups, upgrades, monitoring, HA  

**Note:** Short “free” EC2 periods come from **AWS Free Tier / credits**, not from Scylla Cloud.

### C) ScyllaDB Cloud (managed)

- Fully managed: backups, upgrades, monitoring, SLAs  
- Billed by **nodes + storage + service plan** (not per request like DynamoDB)  
- Plans: Standard / Professional / Premium; On-Demand, Contract (1-3 yr, large discounts), Flex Credits  
- **Free trials (Scylla docs):** ~**30-day** developer trial (small node); ~**48-hour** production evaluation  
- **Pros:** less ops, production HA  
- **Cons:** expensive for early / low traffic  

**Pricing signals**

- AWS Marketplace-style managed contracts often start around **~$20,000 / 12 months** (sizing-dependent; real quotes vary)  
- Official sizing: https://calculator.scylladb.com/  
- Docs: https://www.scylladb.com/pricing/ · https://cloud.docs.scylladb.com/

---

## 4. Region choice (Saudi client)

| Region | Code | Notes for KSA |
| --- | --- | --- |
| Middle East (Bahrain) | `me-south-1` | Low latency to Riyadh; **not** Saudi soil |
| Middle East (UAE) | `me-central-1` | Gulf latency; OpenSearch + common instance types; **not** Saudi soil |
| Saudi Arabia (Riyadh) | `me-central-2` | Best long-term for **in-Kingdom data residency** |

**Recommendation:** keep app + Scylla + OpenSearch in the **same** Middle East region for MVP; plan migration to **Saudi Region** when PDPL / client residency requires it.

---

## 5. Scylla EC2 pricing (Middle East) - ballpark

On-demand Linux, approx. **Bahrain / UAE** (list rates; ~730 hours/month):

| Instance | Approx $/hour | Approx $/month | Approx $/year |
| --- | --- | --- | --- |
| `i3.large` | $0.189 | ~$138 | ~$1,660 |
| `i3.xlarge` | $0.378 | ~$276 | ~$3,310 |
| `i4i.large` | ~$0.208 | ~$152 | ~$1,820 |
| `i4i.xlarge` | $0.416 | ~$304 | ~$3,650 |

| Scenario | Rough compute only | Notes |
| --- | --- | --- |
| 1 × `i4i.large` (learn / MVP) | ~$150-180 / mo · **&lt;$2.2k / yr** | No HA |
| 3 × `i4i.large` (small HA) | ~$450-550 / mo · **~$5.5-6.5k / yr** | Still often &lt; Scylla Cloud entry |
| Scylla Cloud small managed | often **~$1.5-2k+ / mo** · **~$20k / yr** entry signal | Ops included |

EC2 figures exclude boot EBS, snapshots, NAT, data transfer, and engineer time.

---

## 6. Amazon OpenSearch pricing

### Free Tier (new AWS accounts - first 12 months, typical offer)

- Up to **750 hours/month** of single-AZ **`t2.small.search` or `t3.small.search`**  
- Up to **10 GB/month** EBS (Magnetic or General Purpose)  
- Usage **beyond** Free Tier → standard on-demand rates  
- Source: [AWS OpenSearch getting started / Free Tier](https://aws.amazon.com/opensearch-service/getting-started/)

**Our trial domain matches Free Tier:** 1 × `t3.small.search`, 10 GiB, 1-AZ.

### On-demand examples - UAE (`me-central-1`)

| Node type | Approx $/hour | Approx $/month (1 node) | Approx $/year |
| --- | --- | --- | --- |
| `t3.small.search` | $0.0429 | ~$31 | ~$375 |
| `t3.medium.search` | $0.0858 | ~$63 | ~$750 |
| `m7g.large.search` | $0.166 | ~$121 | ~$1,450 |
| `r7g.large.search` | $0.2188 | ~$160 | ~$1,920 |

Bahrain (`me-south-1`) `t3.small.search` is about **$0.04/hour** (~$29/month). Add EBS GB-month + data transfer. Multi-AZ / multi-node multiplies instance hours.

Reserved Instances / Database Savings Plans can cut long-lived domains ~30-50%+ vs on-demand (term-dependent).

**OpenSearch is cheap to start** relative to Scylla Cloud - typically **hundreds $/month** for a small production search domain, not tens of thousands.

---

## 7. Combined cost scenarios for Metr

| Stage | Scylla | OpenSearch | Ballpark infra (excl. Postgres/app) |
| --- | --- | --- | --- |
| **Dev / trial (now)** | Cloud trial **or** Docker | Free Tier `t3.small` | **~$0** while trials/Free Tier apply |
| **Early MVP** | 1× EC2 `i4i.large` ME | 1× `t3.small` or `t3.medium` | **~$180-250 / mo** |
| **Small production** | 3× EC2 `i4i.large` | 2-3× `m7g.large` or similar | **~$700-1,200 / mo** (order of magnitude) |
| **Managed Scylla + OS** | Scylla Cloud (entry ~$20k/yr signal) | Same OpenSearch size | **~$2k+ / mo** before SoftSearch grows |

These are **order-of-magnitude** planning numbers, not invoices.

---

## 8. Recommendation for Metr (Saudi)

1. **Scylla (near term):** prefer **EC2 in a Middle East region** (or Postgres-only if volume is tiny). Use **Scylla Cloud trial** only to validate drivers/TLS - then tear down. Revisit Cloud when traffic, HA SLA, or ops load justify managed entry pricing.  
2. **Search:** prefer **Amazon OpenSearch** in the **same** region as the app. Free Tier for evaluation; grow to multi-node / larger types when search QPS and index size need it. Prefer OpenSearch over Elastic Cloud for AWS-native ops.  
3. **Residency:** design for **AWS Saudi Region (`me-central-2`)** when compliance requires in-Kingdom data.  
4. **Avoid:** Easy create / Observability / Vector-GPU / multi-AZ standby on trial domains (those leave Free Tier).  
5. **Ops hygiene:** rotate trial passwords; delete unused Cloud/OpenSearch resources; keep secrets in env/secrets manager.

---

## 9. Sources

- Scylla pricing & FAQ: https://www.scylladb.com/pricing/  
- Scylla Cloud free trial: https://cloud.docs.scylladb.com/stable/cloud-services/free-trial.html  
- Scylla billing: https://cloud.docs.scylladb.com/stable/cloud-services/billing.html  
- Scylla cost calculator: https://calculator.scylladb.com/  
- Amazon OpenSearch pricing: https://aws.amazon.com/opensearch-service/pricing/  
- OpenSearch Free Tier (getting started): https://aws.amazon.com/opensearch-service/getting-started/  
- Regional OpenSearch rates (aggregator): https://instances.usage.ai/aws/opensearch/region/me-central-1  
- EC2 I4i overview: https://aws.amazon.com/ec2/instance-types/i4i/  

---

*Document prepared for internal client sharing. Update figures before any commercial commitment.*
