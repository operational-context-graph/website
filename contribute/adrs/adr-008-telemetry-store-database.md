---
title: "ADR-008: Time-Series Database for the Telemetry Store"
---

# ADR-008: Time-Series Database for the Telemetry Store

## Context

The Telemetry Store holds and serves telemetry data (metrics, logs, and traces) collected from data center infrastructure. It runs in a Kubernetes cluster and must support both single-node and multi-node deployments.

The key requirements are:

- High-throughput ingestion of time-series data in a multi-node setup.
- Efficient time-range queries and aggregation with sub-second response time.
- Support for all three telemetry signals: metrics, logs, and traces.
- Data compression to optimize storage efficiency.
- Kubernetes-native deployability without requiring an external cluster controller.
- An open, documented query API with no vendor-specific SDK dependency for integration.

Multiple time-series and analytical database technologies were evaluated. Three candidates met the license and governance criteria and showed strong potential for functional fit: Apache IoTDB, Apache SkyWalking BanyanDB, and Apache Doris.

## Decision

**Apache Doris** is selected as the storage technology for the Telemetry Store.

Apache Doris is an open source real-time analytical (OLAP) database with a massively parallel processing (MPP) architecture. It is hosted by the Apache Software Foundation. It uses a MySQL-compatible SQL interface and a columnar storage engine with vectorized query execution.

The deployment consists of two processes:

- The **Frontend (FE)** receives client requests, parses and plans queries, and manages metadata and cluster nodes using an embedded BDB JE journal. No external coordinator such as ZooKeeper is required.
- The **Backend (BE)** stores data in a columnar format and executes query fragments with a vectorized, pipelined engine.

Doris runs as a single node (one FE, one BE) or as a multi-node cluster. In a cluster, FE nodes use a Master/Follower/Observer model and BE nodes store sharded, replicated data. Both deployment modes require no external cluster controller.

Data is ingested through Stream Load (HTTP), Routine Load (Kafka), or the first-party [Apache Doris Exporter](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/exporter/dorisexporter) for the OpenTelemetry Collector. The Doris Exporter provides an opinionated data model for metrics, logs, and traces out of the box.

The query interface is MySQL-compatible SQL. It includes `DATE_TRUNC` for time bucketing, range partitioning, window functions, and analytical aggregation. Doris provides native `JSON`, `VARIANT`, `ARRAY`, `MAP`, and `STRUCT` types for semi-structured and structured data alongside its columnar storage. Observability data is a supported and explicitly documented use case.

## Consequences

### What this enables

- One technology serves the Telemetry Store using the same operational knowledge in both single-node and multi-node deployments.
- The Apache Doris Exporter for the OpenTelemetry Collector provides an opinionated, ready-to-use data model for metrics, logs, and traces. The project can start quickly without designing a custom schema and extend the model later.
- Standard MySQL-compatible SQL, JDBC, and REST keep a clear, low-lock-in exit path. Data is exportable in Parquet and ORC formats.
- Apache Software Foundation governance removes single-vendor relicensing risk.
- The project resolves security and supply-chain concerns by upgrading bundled dependencies and hardening images, not by relying on upstream governance decisions.

### What this costs

- The Apache Doris container image bundles a full JDK, Ubuntu kernel tooling, and many Java connector and framework libraries. Bundled dependencies require hardening before production use and must be kept current thereafter.
- The Doris Frontend is implemented in Java and requires a JVM. This adds JVM management overhead in bare-metal deployments and may introduce JIT compilation latency. Ahead-of-time compilation (for example with GraalVM) is feasible but requires additional engineering effort.

### What this rules out

- Single-vendor time-series databases (ClickHouse, InfluxDB 3 Core, QuestDB, VictoriaMetrics, GreptimeDB, CrateDB) as the primary selection. The project's digital-sovereignty constraint requires independent-foundation or multi-organization governance. Single-vendor projects carry structural relicensing risk that cannot be mitigated by the project.
- TimescaleDB: the required features are gated behind a non-OSI license in any edition that includes them.
