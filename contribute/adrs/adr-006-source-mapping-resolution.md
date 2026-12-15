---
title: "ADR-006: Source Mapping Resolution"
---

# ADR-006: Source Mapping Resolution

## Context

Multiple source mappings can exist in the Schema Registry for the same source record type. Each mapping carries a condition that controls when it should be applied to a given source record.

This creates a performance problem in Data Ingestion. For every incoming source record, all source mappings defined for that source schema must be checked to determine which conditions are satisfied. For a source system such as the NetBox inventory API, a single endpoint yields records for many device types. The number of applicable source mappings can be large. All must be evaluated for each record.

Source record transformation must stay efficient. This matters especially for source systems with many conditional mappings for the same record type.

## Decision

Adoption of a dedicated source mapping resolution optimization is deferred. No resolution mechanism is introduced at this time.

Both evaluated approaches remain viable for introduction later:

- **Connector-provided target artifact types** — the Data Ingestion Protocol envelope is extended with an optional `target_artifact_types` field. A connector that understands its source data can populate this field, and Data Ingestion then considers only source mappings whose target schemas match those types. This requires a breaking change to the protocol but no logic change in the Schema Registry.

- **Source mapping resolution artifacts** — a new schema artifact type is introduced. A resolution artifact contains a program (written in the source mapping language) that, given a source record, returns the set of source mapping references to apply. Data Ingestion evaluates the resolution artifact first, then executes only the resolved mappings. This requires no protocol changes but adds a new artifact type and additional implementation in the Schema Registry and Data Ingestion.

The decision to defer is based on incomplete performance data. Real ingestion workloads have not yet measured the impact of evaluating all source mappings per record. Both options can be adopted later if profiling shows that optimization is necessary.

## Consequences

### What this enables

- No breaking changes to the Data Ingestion Protocol or the Schema Registry are introduced now.
- Both options remain available as follow-on decisions once performance data is collected.
- The Inventory Connector and any future connector can be built first. Resolution optimization can be layered in later if needed.

### What this costs

- For source systems with large numbers of conditional mappings, all mappings for a source schema version are evaluated per record until an optimization is adopted. This may add measurable latency at scale.
- The decision requires revisiting once real ingestion workloads are measured.

### What this rules out

- Requiring connectors to pre-classify source records into sub-schemas as a substitute for a resolution mechanism. This approach splits transformation logic across the connector and Data Ingestion, duplicates effort across connector implementations, and is not a general solution.
