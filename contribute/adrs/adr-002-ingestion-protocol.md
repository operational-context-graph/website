---
title: "ADR-002: Data Ingestion protocol design"
---

# ADR-002: Data Ingestion protocol design

## Context

Data Ingestion is the single write path for all connectors in Operational Context Graph (OCG). Connectors submit records from telemetry sources and inventory sources. Every record must pass schema validation before Data Ingestion writes it to a store.

The connection between a connector and Data Ingestion can be interrupted. After an interruption, the system must minimize data loss and recover without blocking the ingestion of current events. Data Ingestion must identify the last record it processed for a given connector. The connector can then resume from that point.

The choice of communication protocol between connector and Data Ingestion affects error handling, back pressure, scalability, and the complexity of catch-up after an interruption.

## Decision

Connectors push events to Data Ingestion over gRPC using two independent channels: a **live channel** for current events and a **backfill channel** for catch-up events. All connections use mTLS for authentication.

After a reconnect, the connector resumes pushing live events on the live channel immediately. It then queries Data Ingestion for the current watermark (the point up to which all events have been received) and opens the backfill channel to send any events that arrived during the interruption. Each channel delivers events in order within itself.

The backfill channel stops once it reaches the start of live data, closing the gap. The watermark then advances to the current live position and the backfill channel is no longer needed.

Data Ingestion returns errors in the push response. Retry logic lives in the connector. If Data Ingestion is overloaded, it signals back pressure to the connector via `RESOURCE_EXHAUSTED`. Data Ingestion scales horizontally behind a load balancer. Connectors scale horizontally with multiple pods pushing independently.
