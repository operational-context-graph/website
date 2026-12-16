---
title: "ADR-001: Back pressure handling in Data Ingestion"
status: accepted
date: 2026-09-28
---

# Back pressure handling in Data Ingestion

## Context and problem statement

Connectors feed data from data sources into the Data Ingestion. The Data Ingestion then transforms the data into the canonical data format and writes it to the correct store (e.g. the Telemetry Store). Each store can become temporarily overloaded and unable to accept more writes. The system must handle this back pressure without losing data.

## Decision drivers

- Data in flight must not be lost when a store signals it is overloaded.
- Handling back pressure centrally in one place is preferred to setups where these efforts are duplicated and become the responsibility of multiple components.
- The Data Ingestion component is the single write path for all stores.
- The solution must not significantly increase the infrastructure footprint of the platform.

## Considered options

1. Data Ingestion propagates back pressure upstream to the connector.
2. Data Ingestion absorbs back pressure with a persistent outbox.
3. A message broker buffers writes between Data Ingestion and the stores.

### Option 1: Propagate back pressure upstream to the connector

When a store signals overload, Data Ingestion does not acknowledge the connector's request, but instead forwards the back pressure to the connector. The connector retains the data and retries later. Data Ingestion holds no buffer and requires no additional state.
This mechanism is already supported by the current approach, as defined in the Data Ingestion protocol.

This relies on the connector being able to hold and retry the data. Connectors that track a source offset can resume from the last committed position on retry. Connectors that do not track offsets (e.g. some push-based sources without cache) may lose data if they discard records after a non-acknowledgement.

#### Evaluation

- ✅ Data Ingestion remains stateless with respect to back pressure; no buffer or persistent store is needed.
- ✅ No additional infrastructure is required.
- 🟡 Back pressure propagates all the way to the connectors (or even data source).
- ❌ It pushes the back pressure handling responsibility solely to the connectors. Data loss is possible for connectors that do not support source-offset tracking and retry.

### Option 2: Absorb back pressure with a persistent outbox in Data Ingestion

Data Ingestion writes the pending records to a persistent outbox and acknowledges the request from the connector. A delivery process drains the outbox. When a store signals back pressure, it temporarily stops requests to that store and retries later. The outbox is persisted (rather than just keeping it in memory) to be able to resume in case of a restart of the Data Ingestion. Records are removed from the outbox only after the target store acknowledges them, providing at-least-once delivery.

The connector is fully isolated from individual store availability. Back pressure is handled once in Data Ingestion and applies to all stores uniformly.

#### Evaluation

- ✅ Connectors are isolated from store availability.
- ✅ Back pressure logic is implemented once and applies to all stores uniformly.
- 🟡 Data Ingestion requires a persistent store for the outbox, adding an operational dependency. The OCG already includes a PostgreSQL database that can serve this purpose.
- 🟡 The outbox and delivery process add implementation complexity.

### Option 3: Message broker between Data Ingestion and stores

A message broker sits between Data Ingestion and the downstream stores. Data Ingestion publishes records to the broker. Each store subscribes and consumes at its own rate. Consumer lag provides native back pressure; the broker retains records until each store is ready.

#### Evaluation

- ✅ The broker provides durable buffering natively; no outbox needs to be built into Data Ingestion.
- ✅ Each store consumes independently.
- 🟡 A broker was considered and not adopted in the ingestion protocol decision.
- ❌ Adds broker infrastructure to the platform, increasing deployment and operational complexity.

This option would be the logical approach, if the OCG would use a broker for the Data Ingestion protocol (i.e. the communication between the connectors and the Data Ingestion). The broker would already persist the data and handle back pressure for the ingestion. The same pattern could be applied to the communication between the Data Ingestion and the stores, without introducing additional infrastructure components. The ingestion protocol does not use a broker, so this option is not consistent with the current architecture.

## Decision

The decision is to use a combination of Option 1 and Option 2:

- Data Ingestion uses a persistent outbox to absorb back pressure from stores that signal overload.
- Data Ingestion continues to signal back pressure to connectors, if the Data Ingestion itself is overloaded (e.g. when transforming and writing to the outbox is slower than the rate of incoming data from connectors).
- Data Ingestion acknowledges the connector once it has successfully transformed the data to the canonical format and written it to the outbox. The connector can then safely discard the data.
