---
title: "ADR-001: Back pressure handling in Data Ingestion"
---

# ADR-001: Back pressure handling in Data Ingestion

## Context

Connectors feed data from external sources into Data Ingestion. Data Ingestion transforms records into the canonical format and writes them to the appropriate store, such as the Telemetry Store. Any store can become temporarily overloaded and unable to accept writes. The system must handle this back pressure without losing data.

## Decision

Data Ingestion uses a persistent outbox to absorb back pressure from stores.

When a store signals overload, Data Ingestion writes the pending records to its outbox and acknowledges the connector. A delivery process drains the outbox and retries writes to the store once it is ready. The delivery process removes records from the outbox only after the target store acknowledges them. This provides at-least-once delivery.

If Data Ingestion itself becomes overloaded (for example when writing to the outbox is slower than the incoming rate from connectors), it signals back pressure upstream to the connector. The connector retains the data and retries later.

Data Ingestion acknowledges the connector once it has successfully transformed the data and written it to the outbox. The connector can then safely discard the data.
