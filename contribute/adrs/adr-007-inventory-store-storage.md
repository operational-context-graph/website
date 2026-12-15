---
title: "ADR-007: Storage for the Inventory Store"
---

# ADR-007: Storage for the Inventory Store

## Context

The Inventory Store records hardware, software, network, and location assets and their relationships. It must model asset topology as a graph structure and support time-series versioning with millisecond precision.

The Inventory Store serves two main access patterns: batch reads that export asset records to downstream components, and on-demand queries for attribute lookups and shallow traversals of 1–3 hops (for example, rack → server → NIC).

Deep multi-hop traversal is not an Inventory Store requirement.

The initial assumption was that the Inventory Store needed a graph database for relationship modeling. This decision evaluates:

1. Whether the actual access patterns require a dedicated graph engine, or whether a relational database with topology modeling is sufficient.
2. Which database to use for the Inventory Store, given that analysis and the decision drivers.

### Graph engine requirement analysis

The access patterns are: sequential batch reads of asset records, single-asset attribute lookups, and shallow traversals of 1–3 hops. None require deep multi-hop traversal.

A relational database can model asset relationships with a foreign-key adjacency table. Queries up to three hops are straightforward using recursive CTEs or self-joins. A dedicated graph engine adds no material advantage at this traversal depth.

**Conclusion:** A dedicated graph engine is not required for the Inventory Store's access patterns.

## Decision

PostgreSQL is selected as the storage technology for the Inventory Store.

Asset relationships are stored in an adjacency table. Queries across 1–3 hops use a `WITH RECURSIVE` CTE. Starting with PostgreSQL 19, the same query can be expressed as a SQL/PGQ `MATCH` pattern (ISO/IEC 9075-16:2023 Property Graph Queries).

The application layer implements temporal versioning using `validFrom` and `validTo` timestamp columns on asset and relationship rows. Point-in-time queries require explicit timestamp filtering. PostgreSQL provides the required timestamp precision, range types, and window functions to implement the pattern.

[CloudNativePG](https://cloudnative-pg.io/) (CNCF sandbox project, Apache-2.0) provides a production-grade Kubernetes operator with automated failover, backup, and connection pooling.

**Implementation note:** PostgreSQL 19 released as stable in late 2026. Use PostgreSQL 19. The schema design SHOULD treat assets as node rows and relationships as edge rows with source and destination foreign keys. This keeps the data model compatible with SQL/PGQ in PostgreSQL 19 without a redesign.

## Consequences

### What this enables

- An adjacency table stores all asset relationships. Recursive CTEs serve shallow traversal queries up to 3 hops with sub-second response time.
- `validFrom`/`validTo` columns provide complete topology history with millisecond precision. Point-in-time queries are possible with explicit timestamp filtering.
- CloudNativePG provides automated failover, backup, and connection pooling as a Kubernetes operator. No additional infrastructure component is required.
- PostgreSQL exposes a standard SQL interface. No vendor-specific SDK is required for integration.
- The adjacency table schema is compatible with SQL/PGQ (PostgreSQL 19). A future migration to graph-style query syntax requires no data model redesign.
- PostgreSQL's permissive license, 30-year track record, and multi-organization governance make it a low-risk long-term dependency.

### What this costs

- Temporal versioning is an application-level design. The schema and query logic must explicitly handle `validFrom`/`validTo` filtering; it is not built into the storage engine.
- If queries beyond 3 hops become necessary, the relational approach will degrade before a native graph engine would. Query depth should be monitored as the system evolves.
