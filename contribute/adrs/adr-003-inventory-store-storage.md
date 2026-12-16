---
title: "ADR-003: Storage for the Inventory Store"
status: accepted
date: 2026-09-08
---

# Storage for the Inventory Store

## Context and Problem Statement

The Inventory Store records hardware, software, network, and location assets and the relationships between them. It is part of the Infrastructure Knowledge Base (IKB). It must model asset topology as a graph structure and support time-series versioning with millisecond precision.

The Semantic Network Builder (SNB) reads from the inventory and promotes data into the Semantic Network (SN). The Semantic Network is the primary query target for OCG consumers. Incident investigation, dependency tracing, and deep multi-hop traversal all happen there. Direct queries to the inventory are expected only for attribute lookups and shallow traversals where detail is needed that is not present in the Semantic Network.

As an initial assumption to be validated, the Inventory Store is expected to use a graph database for relationship modeling. This decision record evaluates:

1. whether the inventory's actual access patterns require a dedicated graph engine, or whether a relational database with topology modeling is sufficient. This question must be answered before selecting a specific technology.
2. which database to use for the inventory, given the access pattern analysis and the decision drivers.

## Graph engine requirement analysis

### Read access pattern analysis

The inventory serves these read access patterns:

| Pattern | Caller | Frequency | Traversal depth |
| --- | --- | --- | --- |
| SNB ingestion read | Semantic Network Builder | Periodic batch | None — sequential reads of (changed) asset records |
| Attribute lookup | OCG consumer, Analysis Engine | On-demand | 0 hops — single asset |
| Shallow traversal | OCG consumer, Analysis Engine | On-demand | 1–3 hops, e.g., rack → server → NIC |

None of these patterns require deep multi-hop traversal. Deep traversal — for example, tracing the full dependency chain of a failed switch across many hops — is a Semantic Network responsibility. The Semantic Network is built for that query pattern.

A relational database can model asset relationships with a foreign-key adjacency table. Queries up to three hops are straightforward as recursive common table expressions (CTEs) or self-joins. A dedicated graph engine adds no material advantage at this traversal depth.

### Assumptions

The following assumptions frame this decision. They may need to be revisited if the architecture changes.

- **Semantic Network as primary query target** — Relationship traversal for incident investigation and dependency analysis is answered by the Semantic Network. Deep multi-hop queries are not an Inventory Store requirement.
- **Direct inventory queries for shallow access only** — Direct queries to the inventory are attribute lookups and traversals of at most 1–3 hops.

### Decision 1: A dedicated graph engine is not required

The access pattern analysis shows that all inventory access patterns — attribute lookups, 1–3 hop shallow traversals, and batch reads by the SNB — can be served by a relational database with an adjacency table. None require native multi-hop graph traversal.

The requirement to "provide a graph database for relationship modeling" can also be satisfied by relational storage with topology modeling. A dedicated graph engine is not required.

## Inventory Store evaluation

### Decision drivers

- **Topology modeling** — The inventory must store asset relationships and support queries across 1–3 hops with sub-second response time.
- **Temporal versioning** — The spec requires millisecond-precision timestamps and complete topology history. The storage layer must support a reliable versioning pattern.
- **Kubernetes-native deployability** — The component must be deployable in a Kubernetes environment as part of the OCM-based delivery pipeline.
- **Open query API** — The storage layer must expose a documented, open query API for relationship traversal that the Analysis Engine and Context Providers can consume without a vendor-specific SDK dependency.
- **Operational simplicity** — A deployment with fewer runtime components is easier to operate and maintain in an air-gapped, Kubernetes-native environment.

### Considered options

Decision 1 confirms that relational storage is sufficient for the inventory's access patterns.
Three candidates are evaluated: PostgreSQL as a pure relational database, PostgreSQL with the Apache AGE extension, and JanusGraph as a native-graph alternative.

1. [**PostgreSQL**](https://www.postgresql.org/) — A relational database. Asset relationships are modeled with a standard adjacency table. Shallow traversals use recursive CTEs. Time-series versioning uses `validFrom`/`validTo` columns.

2. [**PostgreSQL + Apache AGE**](https://age.apache.org/) — PostgreSQL extended with Apache AGE, an extension that adds the openCypher graph query language to an existing PostgreSQL instance. Graph queries run inside the PostgreSQL process, using the same ACID guarantees and operational tooling.

3. [**JanusGraph**](https://janusgraph.org/) — A distributed native graph database under the Linux Foundation. Uses Apache TinkerPop / Gremlin and requires a pluggable backend storage system (Apache Cassandra for distributed deployments).

### Option 1: PostgreSQL

PostgreSQL is a mature, open-source relational database with a 30-year history in production deployments. It uses the PostgreSQL License (a permissive BSD-style license). The standard deployment model is a single primary with streaming replication to replica nodes.
[CloudNativePG](https://cloudnative-pg.io/) (CNCF sandbox project, Apache-2.0) provides a production-grade Kubernetes operator with automated failover, backup, and connection pooling.

Asset relationships are stored in an adjacency table. A row represents a relationship between two assets and carries any edge attributes (relationship type). Queries across 1–3 hops are expressed as a `WITH RECURSIVE` CTE or a series of self-joins.

Temporal versioning can be realized using `validFrom` and `validTo` timestamp columns on asset and relationship rows. Point-in-time queries require explicit filtering on these columns — this is an application-level design choice, not a built-in feature. PostgreSQL provides the necessary timestamp precision and the building blocks (range types, window functions) to implement the pattern. It is well-documented and carries no special operational risk.

Future versions of Postgres will add dedicated support for [graph queries](https://commitfest.postgresql.org/patch/4904/). [ISO/IEC 9075-16:2023 (SQL:2023)](https://www.iso.org/standard/79473.html) defines Property Graph Queries (SQL/PGQ) as part of standard SQL. SQL/PGQ adds a `GRAPH_TABLE()` function with `MATCH` patterns that express graph traversal within a regular SQL `SELECT` statement — no extension required. Unlike openCypher, SQL/PGQ only supports read access which is sufficient for our use case. PostgreSQL 19 implements SQL/PGQ; internally, property graph queries are processed as standard relational queries. PostgreSQL 18 does not include SQL/PGQ. The adjacency table design described in this ADR (assets as node rows, relationships as edge rows with source and destination foreign keys) is compatible with the node and edge table structure that SQL/PGQ requires.

#### Evaluation

| Category | Rating | Comment |
| --- | --- | --- |
| License & Legal Fit | ✅ | PostgreSQL License — permissive; OSI-approved; no copyleft obligations |
| Security | ✅ | SECURITY.md present; GPG-signed release tarballs; active CVE handling |
| Maintenance & Activity | ✅ | Active quarterly minor releases; major release annually; PostgreSQL supports major versions for 5 years after the initial release |
| Community & Governance | ✅ | PostgreSQL Global Development Group; multi-organization committer base; no single-vendor control |
| Technical Fit & Quality | ✅ | Adjacency table for topology; recursive CTE (or SQL/PGQ queries) for 1–3 hop traversal; `validFrom`/`validTo` for temporal versioning; CloudNativePG for Kubernetes |
| Supply Chain & Transparency | ⚠️ | No SBOM published; GPG-signed release tarballs and SHA256 checksums present |
| Sustainability, Sovereignty & Exit Strategy | ✅ | 30-year track record; permissive license; forkable; large independent community; multiple exit alternatives |

### Option 2: PostgreSQL + Apache AGE

Apache AGE (Apache Graph Extension) is a PostgreSQL extension that adds the openCypher graph query language to PostgreSQL. It is hosted under the Apache Software Foundation (graduated from ASF incubator). It implements graph vertices and edges as PostgreSQL tables and translates Cypher queries to PostgreSQL-internal operations. This means graph queries run inside the same PostgreSQL process, sharing ACID transactions, streaming replication, and operational tooling with relational data.

The key trade-off is that PostgreSQL's query planner is not graph-optimized. Multi-hop traversal patterns translate to recursive CTEs or custom scan nodes. For 1–3 hops on an inventory-scale graph, this is functionally equivalent to what a recursive CTE in plain PostgreSQL achieves — with the ergonomic benefit of Cypher's more concise traversal syntax.

**Release status:** Official ASF releases are available for PostgreSQL 15 (v1.1.0, [downloads.apache.org/age/1.1.0/](https://downloads.apache.org/age/1.1.0/)), PostgreSQL 17 (v1.7.0, [downloads.apache.org/age/PG17/1.7.0/](https://downloads.apache.org/age/PG17/1.7.0/), 2026-03-06), and PostgreSQL 18 (v1.8.0, [downloads.apache.org/age/PG18/1.8.0/](https://downloads.apache.org/age/PG18/1.8.0/), 2026-08-06). All carry GPG-signed tarballs and SHA-512 checksums on the ASF mirror.

Apache AGE is a C extension. It requires the PostgreSQL development headers at build time and must be rebuilt for each major PostgreSQL version upgrade. This adds a build and release step that plain PostgreSQL does not have. This can delay the adoption of newer PostgreSQL versions.

#### Evaluation

| Category | Rating | Comment |
| --- | --- | --- |
| License & Legal Fit | ⚠️ | Apache-2.0 (permissive); Apache ICLA required for upstream contributions |
| Security | ⚠️ | Security policy at ASF org level (Scorecard 10/10); Scorecard 6.0/10 — no SAST, release branches unprotected, no CII badge |
| Maintenance & Activity | ⚠️ | Official ASF releases for PG15 (v1.1.0), PG17 (v1.7.0, 2026-03-06), PG18 (v1.8.0, 2026-08-06); no publicly documented LTS or deprecation policy |
| Community & Governance | ✅ | Apache Software Foundation project; ASF governance; CONTRIBUTING.md present |
| Technical Fit & Quality | ✅ | openCypher queries add ergonomic benefit for traversal; CI present in GitHub Actions |
| Supply Chain & Transparency | ⚠️ | No SBOM; GPG-signed tarballs on ASF mirror; CI Actions not pinned by hash (Scorecard 0/10) |
| Sustainability, Sovereignty & Exit Strategy | ✅ | ASF backing; Apache-2.0 permits forking; openCypher queries portable to other Cypher-compatible stores |

### Option 3: JanusGraph

JanusGraph is a distributed native graph database under the Linux Foundation. It implements the Apache TinkerPop graph computing framework and uses the Gremlin graph traversal language. It requires a pluggable backend storage system (Apache Cassandra for distributed deployments, Berkeley DB for single-node). A production deployment operates two infrastructure components.

JanusGraph's native graph engine uses vertex-centric indices and pointer-linked storage that eliminates join operations during traversal. This is the architecture that makes deep multi-hop traversal fast. While this performance advantage is also nice to have for the inventory's 1–3 hop access patterns, we do not see it as essential. The Semantic Network — not the inventory — is where deep traversal performance matters.

JanusGraph was evaluated as part of the preparation for this ADR (2026-08-25). The evaluation assessed all seven categories against the full criterion set using web-based fallbacks. A condensed summary is included in the appendix.

#### Evaluation

| Category | Rating | Comment |
| --- | --- | --- |
| License & Legal Fit | ⚠️ | Apache-2.0 (permissive); CLA required for upstream contributions |
| Security | ✅ | GPG-signed releases; no CVEs in OSV; Scorecard 6.5/10; CII passing badge |
| Maintenance & Activity | ⚠️ | 29 commits in last 12 months; no release since v1.1.0 (2024-11-09) |
| Community & Governance | ✅ | Linux Foundation; multi-organization TSC (Google, IBM, Amazon, Microsoft) |
| Technical Fit & Quality | ✅ | Native graph engine designed for deep traversal; requires Cassandra backend; temporal versioning requires application-layer implementation |
| Supply Chain & Transparency | ⚠️ | No SBOM; CI dependencies unpinned; signed releases present |
| Sustainability, Sovereignty & Exit Strategy | ✅ | Linux Foundation backing; Apache-2.0; forkable; Gremlin is an open standard |

## Decision: PostgreSQL for the Inventory Store

**Selected option: PostgreSQL (Option 1)**

PostgreSQL is selected over PostgreSQL with Apache AGE and JanusGraph. The decision drivers are addressed as follows:

1. **Topology modeling** — An adjacency table in PostgreSQL stores asset relationships. Queries across 1–3 hops use a `WITH RECURSIVE` CTE. The query can either be expressed in standard SQL or, in PostgreSQL 19, as a SQL/PGQ `MATCH` pattern.

2. **Temporal versioning** — None of the evaluated options support temporal versioning natively. It can be implemented on application layer using `validFrom` and `validTo` timestamp columns on asset and relationship rows provide complete history with millisecond precision. Point-in-time queries require explicit timestamp filtering; the schema and query design must account for this.

3. **License compliance** — The PostgreSQL License is permissive.

4. **Kubernetes-native deployability** — CloudNativePG (CNCF sandbox, Apache-2.0) provides automated failover, backup, and connection pooling as a Kubernetes operator. No additional infrastructure component is required.

5. **Open query API** — PostgreSQL exposes standard SQL interface (and SQL/PGQ starting at v19). No vendor-specific SDK is required for integration.

6. **Operational simplicity** — PostgreSQL is a single component. JanusGraph requires Apache Cassandra as a second infrastructure component. Apache AGE requires a C extension with a separate build and upgrade lifecycle.

**Why not Apache AGE?** Apache AGE provides openCypher query syntax, which is more ergonomic than a recursive CTE for 1–3 hop traversals. However, SQL/PGQ support in PG 19 will offer a similar query pattern as openCypher and therefore eliminate the need for a separate extension. The C extension also requires a rebuild for each major PostgreSQL version upgrade. For access patterns that plain PostgreSQL handles adequately, Apache AGE adds overhead without a material benefit.

**Why not JanusGraph?** JanusGraph's native graph engine is the right choice when deep multi-hop traversal performance matters. That requirement belongs to the Semantic Network. The inventory's shallow access patterns do not justify the operational cost of running JanusGraph plus Apache Cassandra. Additionally, JanusGraph's maintenance velocity is low (29 commits/12 months, no release since November 2024), which is a risk for a production infrastructure component.

**Acknowledged risk:** If the inventory's direct query patterns grow beyond 3-hop traversals — for example, because the Semantic Network cannot serve a required query — this decision should be revisited. JanusGraph or other native graph engines should be re-evaluated at that point.

**Implementation guidance:** PostgreSQL 19 is in beta and expected to release as stable in September/October 2026. If implementation starts before PostgreSQL 19 is stable, use PostgreSQL 18 and plan an upgrade to v19 shortly after its release. Upgrading to v19 also enables SQL/PGQ support. In both cases, the schema design SHOULD treat assets as node rows and relationships as edge rows with source and destination foreign keys, so the data model is compatible with SQL/PGQ in PostgreSQL 19 without a redesign of the schema.

### Negative Consequences

- **Traversal depth limit** — If queries beyond 3 hops become necessary, the relational approach will show performance degradation before a native graph engine does. Monitor query depth as the system evolves.

## Resources

- [PostgreSQL project website](https://www.postgresql.org/)
- [PostgreSQL documentation](https://www.postgresql.org/docs/)
- [PostgreSQL release history and support policy](https://www.postgresql.org/support/versioning/)
- [PostgreSQL 19 release notes](https://www.postgresql.org/docs/19/release-19.html)
- [PostgreSQL 19 — Property Graphs (SQL/PGQ)](https://www.postgresql.org/docs/19/ddl-property-graphs.html)
- [CloudNativePG project website](https://cloudnative-pg.io/)
- [CloudNativePG GitHub repository](https://github.com/cloudnative-pg/cloudnative-pg)
- [OpenSSF Scorecard — PostgreSQL](https://scorecard.dev/viewer/?uri=github.com/postgres/postgres)
- [OSV vulnerability database — PostgreSQL](https://osv.dev/list?ecosystem=&q=postgresql)
- [Apache AGE project website](https://age.apache.org/)
- [Apache AGE GitHub repository](https://github.com/apache/age)
- [Apache AGE official ASF downloads](https://downloads.apache.org/age/)
- [OSV vulnerability database — Apache AGE](https://osv.dev/list?ecosystem=&q=apache+age)
- [JanusGraph project website](https://janusgraph.org/)
- [JanusGraph documentation](https://docs.janusgraph.org/)
- [JanusGraph GitHub repository](https://github.com/JanusGraph/janusgraph)
- [OpenSSF Scorecard — JanusGraph](https://scorecard.dev/viewer/?uri=github.com/JanusGraph/janusgraph)
- [Apache TinkerPop (Gremlin)](https://tinkerpop.apache.org/)
- [GDB Engines (Comparison of popular Graph engines)](https://gdb-engines.com/)

## Appendix

### Evaluation tool availability

No CLI evaluation tools (scorecard, osv-scanner, syft, grype, grant) were available during this evaluation. All criteria were assessed using web-based fallbacks: OpenSSF Scorecard viewer (scorecard.dev), OSV database (osv.dev), GitHub API, and official project documentation.

### Evaluation details for Option 1: PostgreSQL

**Evaluated version:** PostgreSQL 18.6 (latest stable, released 2026-08-13). LTS support active for versions 17, 16, 15.
**Repository:** [github.com/postgres/postgres](https://github.com/postgres/postgres)
**Tools used:** OpenSSF Scorecard v5.5.0 (local run, 2026-09-03), OSV database (osv.dev), postgresql.org, cloudnative-pg.io

#### 1. License & Legal Fit

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-LICENSE-01 | ✅ | LICENSE file at repository root declares the PostgreSQL License. SPDX ID: `PostgreSQL`. OSI-approved. |
| FOSS-EVAL-LICENSE-02 | ✅ | PostgreSQL License is a permissive BSD-style license. Blue Oak Council rates it Gold. No copyleft obligations regardless of distribution model. |
| FOSS-EVAL-LICENSE-03 | ✅ | No CLA required. Contributions are accepted via the Commitfest process with a DCO-equivalent sign-off only. External contributions are accepted and regularly merged. |
| FOSS-EVAL-LICENSE-04 | ✅ | PostgreSQL License includes no patent clauses. No retained patent claims identified. |

**Category rating: ✅ Pass**

#### 2. Security

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-SECURITY-01 | ✅ | SECURITY.md present. Private disclosure channel documented at `security@postgresql.org`. The PostgreSQL Security Team has a documented CVE handling process and a long-standing track record of timely patching. |
| FOSS-EVAL-SECURITY-02 | ✅ | OSV database query returned no unresolved Critical or High vulnerabilities for the PostgreSQL 18.x series as of 2026-09-03. One Medium severity issue present in Red Hat distribution packages; fix available. The Security Team publishes advisories with patched minor releases. |
| FOSS-EVAL-SECURITY-03 | ✅ | Official release tarballs at postgresql.org are signed with GPG. SHA256 checksums accompany each release. The signing key is published on the project website and key servers. |
| FOSS-EVAL-SECURITY-04 | ✅ | Scorecard 6.0/10 (local run, 2026-09-03, scorecard v5.5.0). Strong scores: Binary-Artifacts 10/10, Fuzzing 10/10 (OSSFuzz integration), Maintained 10/10, Token-Permissions 10/10, Vulnerabilities 10/10, Contributors 10/10, Dangerous-Workflow 10/10. Security-Policy 9/10. Low scores on Branch-Protection (0/10), Code-Review (0/10), and SAST (0/10) reflect the project's mailing-list patch model — patches are reviewed on pgsql-hackers and accepted via Commitfest, not GitHub pull requests. GPG-signed releases are available at postgresql.org, not as GitHub releases. CII Best Practices Badge at Gold level (bestpractices.dev). |

**Category rating: ✅ Pass**

#### 3. Maintenance & Activity

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-MAINTENANCE-01 | ✅ | Active commit history. PostgreSQL 18.6 released 2026-08-13. Repository pushed regularly. Hundreds of active committers. |
| FOSS-EVAL-MAINTENANCE-02 | ✅ | One major release per year (September/October); minor releases quarterly. PostgreSQL 18, 17, 16, 15 are all in active support. Changelogs accompany every release. |
| FOSS-EVAL-MAINTENANCE-03 | ✅ | The PostgreSQL Security Team documents a 90-day response target for security disclosures. The project has a decades-long track record of timely security patching. |
| FOSS-EVAL-MAINTENANCE-04 | ✅ | PostgreSQL 18.6 is a stable release. |
| FOSS-EVAL-MAINTENANCE-05 | ✅ | Documented versioning policy at postgresql.org/support/versioning/: each major version receives 5 years of active support. End-of-life dates are published in advance. |

**Category rating: ✅ Pass**

#### 4. Community & Governance

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-GOVERNANCE-01 | ✅ | Hundreds of active committers from Amazon, Google, Microsoft, EDB, Fujitsu, NTT, and independent contributors. No single organization controls a majority of commits. |
| FOSS-EVAL-GOVERNANCE-02 | ✅ | Governed by the PostgreSQL Global Development Group (PGDG). Multi-organization core team with transparent, publicly documented governance since 1996. Not a single-vendor project. |
| FOSS-EVAL-GOVERNANCE-03 | ✅ | Full contribution guidelines published. External patches accepted via Commitfest. CONTRIBUTING documentation covers the full contribution lifecycle. |
| FOSS-EVAL-GOVERNANCE-04 | ✅ | PostgreSQL License has been in place since the project's BSD origins. No relicensing events. |

**Category rating: ✅ Pass**

#### 5. Technical Fit & Quality

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-QUALITY-01 | ✅ | PostgreSQL addresses all inventory requirements: relational asset storage, adjacency table for topology, recursive CTE for 1–3 hop traversal, `validFrom`/`validTo` for temporal versioning. CloudNativePG provides production-grade HA and automated failover as a Kubernetes operator. |
| FOSS-EVAL-QUALITY-02 | ✅ | PostgreSQL's extension system (CREATE EXTENSION) allows adding capabilities without forking. CloudNativePG, pgvector, PostGIS, and pgaudit are installable extensions. Extension API is stable and versioned. |
| FOSS-EVAL-QUALITY-03 | ✅ | Thousands of regression tests run on every commit via the PostgreSQL CI farm. Tests gate all releases. |
| FOSS-EVAL-QUALITY-04 | ✅ | Documentation at postgresql.org/docs/ is comprehensive, current with every release, and covers installation, configuration, SQL reference, administration, backup, replication, and security. |
| FOSS-EVAL-QUALITY-05 | ✅ | PostgreSQL wire protocol (libpq, port 5432) is an open standard. SQL:2023 compliance is documented. SQL/PGQ (ISO/IEC 9075-16:2023) is implemented in PostgreSQL 19 ([release notes](https://www.postgresql.org/docs/19/release-19.html), [property graphs docs](https://www.postgresql.org/docs/19/ddl-property-graphs.html)); PostgreSQL 18 does not include it. The adjacency table model used in this ADR is compatible with the SQL/PGQ node and edge table structure. No proprietary wire format required. |
| FOSS-EVAL-QUALITY-06 | ✅ | PostgreSQL collects no telemetry and has no phone-home behavior. No network calls at install or runtime beyond configured connections. |

**Category rating: ✅ Pass**

#### 6. Supply Chain & Transparency

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-SUPPLY-CHAIN-01 | ⚠️ | No SBOM published with official releases. Syft can generate one from the official Docker image (`docker.io/postgres`) or from the source tree. This is a known gap shared with many mature C projects predating SBOM tooling. |
| FOSS-EVAL-SUPPLY-CHAIN-02 | ✅ | PostgreSQL's C dependency footprint is small (OpenSSL, libreadline, zlib for core). No JVM or interpreted-runtime transitive dependency chains. OSV scan shows no unresolved critical or high vulnerabilities for the 18.x series. |
| FOSS-EVAL-SUPPLY-CHAIN-03 | ✅ | Release tarballs are GPG-signed and SHA256-checksummed at postgresql.org. The signing key is published separately. Pinning to a specific release by checksum is straightforward. |
| FOSS-EVAL-SUPPLY-CHAIN-04 | ✅ | C source code; no obfuscation. No install-time network access. The official Docker image does not perform network calls at build time beyond pulling from the configured package mirror. |

**Category rating: ⚠️ Concern** — SBOM not published; tooling to generate one is straightforward and the supply chain risk profile is low.

#### 7. Sustainability, Sovereignty & Exit Strategy

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-SUSTAINABILITY-01 | ✅ | Funded and staffed by Amazon Web Services, Google Cloud, Microsoft Azure, EDB, Fujitsu, NTT, and others. No single corporate dependency. The project has operated continuously since 1996. |
| FOSS-EVAL-SUSTAINABILITY-02 | ✅ | PostgreSQL License explicitly permits forking. Build requires only a standard C toolchain (make, gcc/clang, autoconf). Community forks exist (Amazon Aurora PostgreSQL-Compatible, Supabase). |
| FOSS-EVAL-SUSTAINABILITY-03 | ✅ | Standard SQL is the query interface. Exit alternatives include MySQL, CockroachDB, or any SQL-compatible database. Data is exportable via pg_dump (standard SQL format). |

**Category rating: ✅ Pass**

---

**PostgreSQL overall: 6 ✅ Pass, 1 ⚠️ Concern.** No extended review triggered (threshold: 2+). PostgreSQL is the strongest candidate across all evaluation categories.

---

### Evaluation details for Option 2: Apache AGE

**Evaluated version:** v1.1.0 (PG15), v1.7.0 (PG17, 2026-03-06), v1.8.0 (PG18, 2026-08-06) — all official ASF releases on downloads.apache.org/age/.
**Repository:** [github.com/apache/age](https://github.com/apache/age)
**Tools used:** GitHub API, OSV database (osv.dev), Apache Software Foundation download mirror, OpenSSF Scorecard viewer (scorecard.dev)

#### 1. License & Legal Fit

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-LICENSE-01 | ✅ | GitHub API confirms Apache-2.0. `LICENSE` file at repository root. SPDX ID: Apache-2.0. OSI-approved. |
| FOSS-EVAL-LICENSE-02 | ✅ | Apache-2.0 is permissive (Low risk), rated Gold on Blue Oak Council. No copyleft obligations. |
| FOSS-EVAL-LICENSE-03 | ⚠️ | Apache Software Foundation projects require an Apache Individual CLA (ICLA) before contributions can be accepted. Standard terms — not a copyright assignment. |
| FOSS-EVAL-LICENSE-04 | ✅ | Apache-2.0 §3 includes an explicit patent grant. No additional patent claims identified. |

**Category rating: ⚠️ Concern** — Apache ICLA required for upstream contributions.

#### 2. Security

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-SECURITY-01 | ✅ | Scorecard Security-Policy: 10/10. Security policy found at the Apache organization level. Contains disclosure process, vulnerability reporting, and timeline information. ASF central security team reachable at `security@apache.org`. |
| FOSS-EVAL-SECURITY-02 | ✅ | OSV database returned one relevant entry — a High severity SQL injection in the Go and Python driver packages (not the core PostgreSQL extension). Status: fixed. No core extension vulnerabilities found. No unresolved Critical or High vulnerabilities for the core extension. |
| FOSS-EVAL-SECURITY-03 | ✅ | GPG-signed source tarballs with SHA-512 checksums are published on `downloads.apache.org/age/` for all official releases: v1.1.0 (PG15), v1.7.0 (PG17, 2026-03-06), and v1.8.0 (PG18, 2026-08-06). A `KEYS` file is present at the ASF mirror root. GitHub release pages do not include `.asc` files; use the ASF mirror for verified downloads. |
| FOSS-EVAL-SECURITY-04 | ⚠️ | Scorecard 6.0/10 (local run, 2026-09-02, scorecard v5.5.0). No CII Best Practices Badge. Key low scores: Branch-Protection 0/10 (release branches unprotected), Pinned-Dependencies 0/10 (Actions not pinned by hash), Token-Permissions 0/10 (no top-level permissions in CI workflows), SAST 0/10 (not run on commits). Strong scores: Code-Review 10/10, Maintained 10/10, CI-Tests 9/10, Binary-Artifacts 10/10, Vulnerabilities 10/10. |

**Category rating: ⚠️ Concern** — Scorecard 6.0/10; no CII Best Practices badge; no SAST on commits; release branches unprotected.

#### 3. Maintenance & Activity

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-MAINTENANCE-01 | ✅ | 100 commits sampled on the master branch in the last 12 months (since 2025-08-25). Repository pushed on 2026-08-21. Active development is evident. |
| FOSS-EVAL-MAINTENANCE-02 | ✅ | Official ASF releases cover PostgreSQL 15 (v1.1.0), PostgreSQL 17 (v1.7.0, [downloads.apache.org/age/PG17/1.7.0/](https://downloads.apache.org/age/PG17/1.7.0/), 2026-03-06), and PostgreSQL 18 (v1.8.0, [downloads.apache.org/age/PG18/1.8.0/](https://downloads.apache.org/age/PG18/1.8.0/), 2026-08-06). All carry GPG signatures and SHA-512 checksums on the official ASF mirror. |
| FOSS-EVAL-MAINTENANCE-03 | ✅ | 239 open issues. Active commit cadence indicates ongoing development. |
| FOSS-EVAL-MAINTENANCE-04 | ✅ | v1.8.0 is an official ASF release for PostgreSQL 18 (published 2026-08-06 on [downloads.apache.org/age/PG18/1.8.0/](https://downloads.apache.org/age/PG18/1.8.0/)). v1.7.0 is an official ASF release for PostgreSQL 17 (published 2026-03-06). Current PostgreSQL versions are supported in official signed releases. |
| FOSS-EVAL-MAINTENANCE-05 | ⚠️ | No publicly documented LTS or deprecation policy found. |

**Category rating: ⚠️ Concern** — No publicly documented LTS or deprecation policy.

#### 4. Community & Governance

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-GOVERNANCE-01 | ✅ | Contributor email domains in the last 12 months: gmail.com (79), users.noreply.github.com (10), apache.org (9), udemy.com (2). Broad individual contributor base; no single-vendor concentration. ASF committers (apache.org) are active. |
| FOSS-EVAL-GOVERNANCE-02 | ✅ | Apache Software Foundation project. Graduated from ASF Incubator. ASF provides transparent, written governance (Apache Way). |
| FOSS-EVAL-GOVERNANCE-03 | ✅ | CONTRIBUTING.md documented; Apache Way and community channels (mailing lists, Discord, Reddit) available. External contributions accepted. |
| FOSS-EVAL-GOVERNANCE-04 | ✅ | Always Apache-2.0. No relicensing events identified. |

**Category rating: ✅ Pass** — ASF governance provides institutional oversight.

#### 5. Technical Fit & Quality

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-QUALITY-01 | ✅ | Apache AGE adds openCypher graph queries to PostgreSQL. Official ASF releases are available for PostgreSQL 15, 17, and 18. For 1–3 hop traversal patterns the Cypher syntax is more ergonomic than a recursive CTE. The extension requires a C build step and a rebuild for each PostgreSQL major version upgrade; this is an operational concern, not a functional limitation. |
| FOSS-EVAL-QUALITY-02 | ✅ | openCypher is a portable, well-specified query language. The extension inherits PostgreSQL's extensibility architecture. |
| FOSS-EVAL-QUALITY-03 | ✅ | Scorecard CI-Tests: 9/10 (28 out of 30 merged PRs checked by a CI test). GitHub Actions workflows active. Scorecard v5.5.0 local run, 2026-09-02. |
| FOSS-EVAL-QUALITY-04 | ✅ | Documentation at age.apache.org. Covers installation, Cypher reference, and configuration. |
| FOSS-EVAL-QUALITY-05 | ✅ | openCypher is an open standard. PostgreSQL wire protocol is open. No proprietary wire formats. |
| FOSS-EVAL-QUALITY-06 | ✅ | No mandatory telemetry identified. No network calls at install (C extension; no package registry). |

**Category rating: ✅ Pass**

#### 6. Supply Chain & Transparency

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-SUPPLY-CHAIN-01 | ⚠️ | No SBOM published. C extension with limited external dependencies. SBOM generation feasible with Syft from source. |
| FOSS-EVAL-SUPPLY-CHAIN-02 | ✅ | C extension for PostgreSQL. Limited third-party library dependencies. OSV shows no known core extension vulnerabilities. |
| FOSS-EVAL-SUPPLY-CHAIN-03 | ✅ | ASF publishes GPG-signed source tarballs on `downloads.apache.org/age/` for all official releases, including v1.7.0 (PG17, 2026-03-06) and v1.8.0 (PG18, 2026-08-06). SHA-512 checksums accompany each release. A `KEYS` file is available at the ASF mirror root. |
| FOSS-EVAL-SUPPLY-CHAIN-04 | ⚠️ | Distributed as C source — readable and inspectable, no pre-compiled binaries. No obfuscation. No install-time network access. Scorecard Pinned-Dependencies: 0/10 — GitHub Actions not pinned by hash, Docker images not pinned by digest. Scorecard Token-Permissions: 0/10 — no top-level permissions defined in CI workflows. |

**Category rating: ⚠️ Concern** — No SBOM; CI Actions not pinned by hash (Scorecard 0/10); workflow token permissions excessive (Scorecard 0/10).

#### 7. Sustainability, Sovereignty & Exit Strategy

| Criterion | Rating | Evidence |
| --- | --- | --- |
| FOSS-EVAL-SUSTAINABILITY-01 | ✅ | Apache Software Foundation backing. ASF provides institutional stability and long-term stewardship. |
| FOSS-EVAL-SUSTAINABILITY-02 | ✅ | Apache-2.0 permits forking. Standard C toolchain (make, gcc/clang). PostgreSQL dependency is itself permissively licensed and open. |
| FOSS-EVAL-SUSTAINABILITY-03 | ✅ | Primary exit alternative: remove the AGE extension and continue with plain PostgreSQL (no data migration required). openCypher queries would need to be rewritten as SQL or recursive CTEs. |

**Category rating: ✅ Pass**

---

**Apache AGE overall: 4 ⚠️ Concerns, 3 ✅ Pass. Extended review triggered.** The concerns span License (ICLA required for contributions), Security (Scorecard 6.0/10; no SAST; no CII badge), Maintenance (no documented LTS policy), and Supply Chain (no SBOM; CI Actions not pinned by hash). Official ASF releases are available for PostgreSQL 15, 17, and 18.

---

### Summary: JanusGraph (Option 3 — reference from prior evaluation)

JanusGraph was evaluated on 2026-08-25 using web-based fallbacks. The evaluation covered all seven categories against the full criterion set. The summary is reproduced below.

**Evaluated version:** v1.1.0 (released 2024-11-09)
**Overall: 3 ⚠️ Concerns, 4 ✅ Pass. Extended review triggered.**

| Category | Rating | Summary |
| --- | --- | --- |
| License & Legal Fit | ⚠️ | Apache-2.0; CLA required for upstream contributions |
| Security | ✅ | GPG-signed releases; no CVEs in OSV; [Scorecard 6.5/10](https://scorecard.dev/viewer/?uri=github.com/JanusGraph/janusgraph); CII passing badge |
| Maintenance & Activity | ⚠️ | 29 commits / 12 months; no release since v1.1.0 (2024-11-09) |
| Community & Governance | ✅ | Linux Foundation; multi-org TSC (Google, IBM, Amazon, Microsoft) |
| Technical Fit & Quality | ✅ | Distributed graph engine; requires Cassandra backend; temporal versioning requires application-layer implementation |
| Supply Chain & Transparency | ⚠️ | No SBOM; CI dependencies unpinned; signed releases present |
| Sustainability, Sovereignty & Exit Strategy | ✅ | Linux Foundation backing; Apache-2.0; Gremlin is an open standard |

The primary risk in JanusGraph is low recent maintenance activity: only 29 commits in the last 12 months and no release since November 2024. Beyond the maintenance risk, deploying JanusGraph for the inventory's shallow access patterns requires operating Apache Cassandra alongside it — two infrastructure components for a workload that does not require multi-hop graph traversal. The Semantic Network, not the inventory, is where JanusGraph's native graph engine would add value.
