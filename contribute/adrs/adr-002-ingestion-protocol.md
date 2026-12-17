---
title: "ADR-002: Data Ingestion protocol design"
status: accepted
date: 2026-09-21
---

# Data Ingestion protocol design

## Context and problem statement

The Operational Context Graph (OCG) builds a semantic model of IT infrastructure. Data Ingestion is the write path — the single entry point through which all connectors submit records. Multiple connector types contribute data: telemetry connectors submit metrics and logs, inventory connectors submit device and service records, and other connector types submit a mix of both. Every record must be validated against a schema from the Schema Registry before it is written.

The connection between the data source and the connector, as well as the connection between a connector and Data Ingestion may be interrupted. When this happens, records generated during the outage must not be permanently lost. The design cannot guarantee zero data loss — the extent to which data can be preserved also depends on how the data source communicates with the connector — but it must minimize the risk. To recover after an interruption, Data Ingestion must be able to identify the last record it processed for a given connector and request any records it missed.

The communication pattern between the data source and the connector varies by connector type. Some sources push data directly to the connector (e.g., telemetry pushed in real time). Others maintain a telemetry sink (e.g. OpenSearch) that the connector polls on a schedule.

The choice of communication protocol between connector and Data Ingestion affects error handling, throttling, scalability, and the complexity of the catch-up mechanism. This ADR records the considered options and the reasoning behind the decision.

## Assumptions

- Connectors are usually deployed as part of the OCG, close to Data Ingestion.
- The connection between the data source and the connector, as well as between the connector and the Data Ingestion may be unreliable. The design must minimize data loss on interruption; strict zero-loss guarantees are not required.
- Data Ingestion must be able to retrieve the last processed ID or timestamp for a given connector to support catch-up after a restart.
- All records must pass schema validation before they are written. There is no path for unvalidated records to reach the store. Invalid records sent by the connector must be rejected.
- We need to support scalability

## Decision Drivers

- Error handling
- Throttling and back pressure
- Scalability of connectors
- Scalability of Data Ingestion
- Authentication
- Complexity
- Live data availability: the connector must be able to ingest current events immediately after reconnecting, even when catch-up data is pending

## Considered Options

Seven options are considered. All options use mTLS for authentication.

1. **gRPC server streaming (single channel)** — Data Ingestion opens a stream to each connector; the connector answers with a stream of events. Catch-up uses the same stream by passing a cursor when the stream opens.
2. **gRPC server streaming with dedicated catch-up channel** — same as Option 1, but adds a separate time-range query endpoint on the connector so Data Ingestion can fetch historical records independently of the live stream.
3. **Push with catch-up queries** — connectors push events to Data Ingestion; Data Ingestion calls back to the connector to fetch missed records after an interruption.
4. **Push with position endpoint on Data Ingestion** — connectors push events; Data Ingestion tracks the last processed position per connector. The connector queries this position on startup and resumes from there.
5. **Push with dual-channel delivery and watermark on Data Ingestion** — connectors push on two independent channels: a live channel for current events and a historical channel for catch-up. Data Ingestion tracks a per-connector watermark (the frontier up to which all events are complete).
6. **Push with persistence in connector** — connectors push events and persist their own send position; on reconnect, the connector resumes from its last saved state without input from Data Ingestion.
7. **Kafka with Kafka Connect Source Offset** — connectors publish events to Kafka; Data Ingestion subscribes to it.

### Option 1: gRPC server streaming (single channel)

Data Ingestion initiates a connection to each connector and opens a server-side stream. The connector answers with a stream of events as they arrive. Data Ingestion can include a cursor (last processed ID or timestamp) when opening the stream, so the connector can resume from the correct position after an interruption. With this approach, the Data Ingestion needs to know the address of every connector.

#### Scalability issues

If a connector is scaled horizontally, Data Ingestion must detect new pods and open new streams. Without a standard notification mechanism, this requires polling or a custom service discovery mechanism. Using a load balancer in front of the connector pods is not sufficient because the load balancer would only establish a long-lived connection to one pod. Therefore, the Data Ingestion only subscribes to the subset of data of one pod (assuming that the different connector pods are responsible for a different subset of data). This could be addressed by requiring that all connector pods use a shared state, but this imposes additional complexity on the connector side.

If Data Ingestion is scaled horizontally, the Data Ingestion pods must coordinate which pod connects to which connector; without coordination, every pod connects to every connector. This could be implemented, but it would introduce additional complexity.

#### Evaluation

- ✅ Throttling: Data Ingestion controls the stream lifecycle — it can close and reopen when ready.
- ✅ Batching not required: the connector streams events as they arrive.
- 🟡 Catch-up: cursor is passed when opening the stream; the connector replays from that position on the same channel. Historical records arrive before current data.
- ❌ Live data during catch-up: replay and live events share the only available channel; live events are queued behind historical records until replay completes.
- 🟡 Error handling: errors cannot be returned inline; they must go to a dead-letter queue, or bidirectional streaming must be used.
- 🟡 Topology: Data Ingestion must know the address of every connector.
- ❌ Scaling Data Ingestion: pods must coordinate which pod connects to which connector; without coordination, every pod connects to every connector.
- ❌ Scaling connector: Data Ingestion must detect new connector pods and open new streams; no standard notification mechanism exists.

This approach is ruled out due to the scalability issues.

### Option 2: gRPC server streaming with dedicated catch-up channel

Same connection model as Option 1: Data Ingestion opens a live stream to each connector. In addition, connectors expose a query endpoint that Data Ingestion can call to fetch events for a given time range. After an interruption, Data Ingestion queries the connector for the missing time window while live data continues to flow on the normal stream. The catch-up query can be based on a time range or a cursor.

Because the two channels are independent, current data continues to arrive on the live stream while historical records are filled in asynchronously via the query endpoint. The connector must maintain a queryable event store to serve these requests.

#### Scalability issues

Option 2 shares the same scalability problems as Option 1. Data Ingestion must still know the address of every connector, and pods must coordinate stream assignment when scaled horizontally.

#### Evaluation

- ✅ Throttling: Data Ingestion controls the stream lifecycle.
- ✅ Batching not required: the connector streams events as they arrive.
- ✅ Catch-up: a dedicated time-range query endpoint on the connector allows Data Ingestion to fill gaps independently of the live stream; current data is not delayed during catch-up.
- ✅ Live data during catch-up: live events continue to flow on the stream while the catch-up query fills the gap independently on a separate channel.
- 🟡 Error handling: errors cannot be returned inline on the stream; they must go to a dead-letter queue, or bidirectional streaming must be used.
- 🟡 Topology: Data Ingestion must know the address of every connector for both the live stream and the catch-up queries.
- ❌ Complexity: connector must maintain a queryable historical store; Data Ingestion must implement time-range query logic.
- ❌ Scaling Data Ingestion: pods must coordinate which pod connects to which connector; without coordination, every pod connects to every connector.
- ❌ Scaling connector: Data Ingestion must detect new connector pods and open new streams; no standard notification mechanism exists.

This approach is ruled out due to the same scalability issues as Option 1.

### Option 3: Push with catch-up queries

Connectors push events to Data Ingestion using a unary RPC call. Even for unary calls, gRPC establishes a long-lived HTTP connection. After a connection interruption, Data Ingestion calls back to the connector's query endpoint to fetch missed records. The Data Ingestion could either use exponential backoff, or wait until the connector pushes the next time. The connector must expose a queryable interface. The Data Ingestion must know the address of every connector.

Similar to Options 1 and 2, the catch-up query is initiated by Data Ingestion and is prone to the same scalability issues. The approach requires that both components know each other's addresses, which is not ideal.

#### Evaluation

- ✅ Error handling: Data Ingestion returns errors in the push response; retry logic lives in the connector.
- ✅ Scaling connector: multiple pods push independently; no coordination required.
- ✅ Catch-up: connector pushes live data; Data Ingestion queries the connector for missed records when the connection is re-established. Live data and historical records may be interleaved.
- ✅ Live data during catch-up: the connector continues pushing live events; Data Ingestion fetches missed records on a separate call path. Live events are never blocked by the catch-up.
- 🟡 Topology: connectors know Data Ingestion for push; Data Ingestion must know connectors for catch-up queries.
- 🟡 Throttling: Data Ingestion signals overload via `RESOURCE_EXHAUSTED`; the connector must implement backoff.
- 🟡 Scaling Data Ingestion: requires a load balancer or client-side load balancing.
- ❌ Complexity: the connector must expose a separate query API; catch-up calls require Data Ingestion to know connector addresses.

This approach is ruled out due to the scalability of the connectors.

### Option 4: Push with position endpoint on Data Ingestion

Connectors push events to Data Ingestion. Each request includes the last processed position (ID or timestamp) acknowledged by Data Ingestion in its previous response. The connector uses this to resume from the correct point after a connection drop.

On crash or restart, the connector has no in-memory position to send. It queries Data Ingestion on startup for the last acknowledged position before resuming pushes. Data Ingestion must expose a per-connector position endpoint to support this.

#### Evaluation

- ✅ Error handling: Data Ingestion returns errors in the push response; retry logic lives in the connector.
- ✅ Scaling connector: multiple pods push independently; no coordination required.
- 🟡 Topology: connectors must manage their own connection configuration to reach Data Ingestion; no reverse communication from Data Ingestion to connectors is needed.
- 🟡 Catch-up: the connector resumes from the last acknowledged position; records are delivered in order on a single channel. Historical records arrive before current data.
- ❌ Live data during catch-up: the single channel delivers historical records first; live events are queued behind them until catch-up completes.
- 🟡 Throttling: Data Ingestion signals overload via `RESOURCE_EXHAUSTED`; the connector must implement backoff.
- 🟡 Scaling Data Ingestion: requires a load balancer or client-side load balancing.
- 🟡 Complexity: both sides must implement the cursor exchange; Data Ingestion must additionally expose a position query endpoint.

### Option 5: Push with dual-channel delivery and watermark on Data Ingestion

Connectors push events to Data Ingestion on two independent channels: a **live channel** for current events and a **backfill channel** for catch-up events.

After a reconnect, the connector resumes pushing live events on the live channel immediately. On startup, the connector queries Data Ingestion for the current watermark to know where to begin the backfill channel. Parallel to the live channel, it opens the backfill channel and sends events from the last watermark up to the point where live data resumes, in order.

Both channels deliver events in order within themselves. This is required to be able to advance the watermark.

The backfill channel stops once it reaches the start of live data — the gap is closed.

#### Watermark semantics

The watermark marks the point up to which all events have been received — it is not the latest event timestamp. While a gap exists, the watermark advances only as the backfill channel fills it. When the historical channel catches up to the start of live data, the gap is closed. The watermark jumps to the current live position and the historical channel is no longer needed.

#### Repeated connection interruptions

If the connector disconnects again during an active catch-up, the new gap includes events already ingested on the live channel. These events will be re-sent on the new backfill channel and the OCG must deduplicate them.

#### Evaluation

- ✅ Error handling: Data Ingestion returns errors in the push response; retry logic lives in the connector.
- ✅ Scaling connector: multiple pods push independently; no coordination required.
- 🟡 Topology: connectors manage their own connection configuration to reach Data Ingestion; no reverse communication needed.
- ✅ Catch-up: live events are ingested immediately after reconnect; the connector is never blocked waiting for historical records to be replayed first; watermark advances through historical until the gap is closed, then jumps to the live position.
- 🟡 Throttling: Data Ingestion signals overload via `RESOURCE_EXHAUSTED`; the connector must implement backoff.
- 🟡 Scaling Data Ingestion: requires a load balancer or client-side load balancing.
- ❌ Complexity: the connector must manage two channels and maintain ordering on each; Data Ingestion must implement watermark tracking.
- ❌ Deduplication pressure: a second disconnect during catch-up produces duplicate events on the backfill channel. Deduplication requires sufficient compute and a caching window wide enough to cover the catch-up period.

### Option 6: Push with persistence in connector

Connectors push events to Data Ingestion and persist their own send position locally. If the connection is interrupted, the connector resumes from its last saved position when the connection is re-established. Data Ingestion does not need to track or communicate the connector's position.
It is up to the connector to decide if catch-up functionality is required. If the connector requires catch-up, it might implement its own persistence and resumption logic. Data Ingestion does not need to know the connector's position.

#### Evaluation

- 🟡 Topology: connectors must manage their own connection configuration to reach Data Ingestion; no reverse communication from Data Ingestion to connectors is needed.
- ✅ Error handling: Data Ingestion returns errors in the push response; retry logic lives in the connector.
- ✅ Catch-up: the connector handles resumption autonomously — Data Ingestion requires no changes. The connector resumes from its locally persisted position; the connector can decide in which order it sends the events.
- 🟡 Live data during catch-up: the connector controls event ordering; Data Ingestion does not enforce that live events take priority. Whether live events are available during catch-up depends on the connector implementation.
- ✅ Scaling connector: multiple pods push independently; no coordination required.
- 🟡 Throttling: Data Ingestion signals overload via `RESOURCE_EXHAUSTED`; the connector must implement backoff.
- 🟡 Scaling Data Ingestion: requires a load balancer or client-side load balancing.
- ❌ Complexity: connector must implement durable local state; persistence logic must survive pod restarts.

### Option 7: Kafka with Kafka Connect Source Offset

Connectors are implemented as Kafka Connect source connector plugins and publish events to a Kafka topic. Data Ingestion subscribes as a standard Kafka consumer group.

Kafka Connect stores each connector's source offset — its position in the source system, for example the last processed record ID — in an internal Kafka topic (`connect-offsets`) after each batch is delivered. On restart, the framework reads the last saved offset and passes it to the connector before it resumes. This eliminates the need for a separate catch-up mechanism for the connector restart case. Data Ingestion's position is tracked by consumer group offsets, which Kafka manages natively.

#### Language constraint

Kafka Connect plugins must be implemented on the JVM (Java or Kotlin). Connectors written in other languages — Go, Python, Rust — cannot be used as Kafka Connect plugins directly. They would need a thin JVM shim that delegates to the actual connector logic, which adds a build and deployment dependency.

#### Evaluation

- ✅ Throttling: Data Ingestion pulls at its own pace — backpressure is natural.
- ✅ Scaling Data Ingestion: consumer group pods process different partitions — fan-out is built in.
- ✅ Scaling connector: Kafka Connect distributes tasks across workers automatically.
- ✅ Catch-up (connector restart): Kafka Connect stores source offsets and restores position on restart — no separate mechanism needed. Records are replayed in order from the last committed offset; historical records arrive before current data.
- ❌ Live data during catch-up: Kafka topics are consumed in offset order; live events queue behind historical records on each partition until catch-up completes.
- 🟡 Topology: all components must know the broker address.
- 🟡 Error handling: errors cannot be returned to the connector inline; they must go to a dead-letter topic.
- ❌ Language constraint: connectors must be JVM plugins; connectors written in other languages require a JVM wrapper.
- ❌ Complexity: requires Kafka, a Kafka Connect cluster, and connectors implemented as Kafka Connect plugins.

## Decision

Option 5 — **Push with dual-channel delivery and watermark on Data Ingestion** — is selected.

It does not suffer for the scalability issues and it provides the lowest latency for the current OCG state: live events are ingested immediately after a connector reconnects. The catch-up runs in parallel, so the OCG is never blocked waiting for old records to arrive before new ones can be written. Like Option 4, it requires no additional infrastructure beyond gRPC.

### Option 6 as an optimization

Option 6 is not ruled out. A connector that has access to a local database can persist its last processed position there. On restart, it reads the position locally instead of querying Data Ingestion — avoiding the startup call entirely. Both approaches are compatible with the same push protocol.

### Extensibility

This decision does not preclude adding other communication patterns in the future.
