---
title: "ADR-003: Canonical Data Model for Operational Context Graph"
---

# ADR-003: Canonical Data Model for Operational Context Graph

## Context

The Operational Context Graph (OCG) provides a unified, authoritative view of data center infrastructure, applications, and operational concepts. It normalizes data from heterogeneous sources. No standardized semantic representation exists for this cross-domain scope.

Several industry standards cover parts of this domain: Asset Administration Shell (AAS/IEC 63278-1) for digital twins, DMTF Redfish for hardware management, YANG/OpenConfig for network device modeling, and OpenTelemetry Semantic Conventions for telemetry. Each standard is authoritative within its own domain but none spans the full cross-domain scope OCG requires.

## Decision

OCG defines and owns a canonical cross-domain entity, identity, and relationship model. Industry standards (AAS, DMTF Redfish, YANG/OpenConfig, OpenTelemetry) remain authoritative within their respective domains and connect to OCG through explicit mappings.

### Model structure

Every OCG entity inherits from a **BaseModel** with four required fields: `iri`, `artifact_type`, `source_system`, `extensions`. One optional pipeline field, `ingested_at`, is also available. Two child models extend BaseModel:

- **EntityModel** — persistent entities (physical assets, logical resources, operational entities). Adds optional source lifecycle fields: `source_id`, `created_at_source`, `last_updated_at_source`.
- **TelemetryModel** — immutable observations (metrics, logs, spans). Contains time and signal fields; does not carry EntityModel lifecycle fields.

Deployment-specific fields go in the `extensions` object. No vendor-specific identifiers appear in the core model.

### Entity categories

OCG groups entities into four categories:

- **Physical Assets** — tangible infrastructure hardware (servers, chassis, network appliances)
- **Logical Resources** — software-defined entities (hypervisors, VMs, containers, services) that run on physical assets
- **Telemetry Entities** — observable signals (metric, log, span)
- **Operational Entities** — transient events and objectives (incidents, maintenance, change requests, SLOs)

### Identity

OCG uses a three-tier identifier model:

- **Strong** — serial numbers, globally unique UUIDs
- **Medium** — system-specific IDs, hostnames, MAC addresses
- **Weak** — IP addresses, dynamically assigned names, transient references

Post-ingest entity resolution correlates identifiers across sources to produce a single canonical entity per real-world object. When two sources report the same physical entity under different identifiers, OCG resolves them using identifier priority. A strong-identifier match triggers a merge. Medium identifiers use configurable rules (last-write-wins by default). Weak identifiers are recorded in extensions and used for best-effort relationship linking only.

### Relationships

Cross-domain edges connect entities:

- **Physical → Logical**: HOSTS (hardware hosts software)
- **Logical → Telemetry**: EMITS (services emit signals)
- **Telemetry → Operational**: FIRES\_ON / TRIGGERS (signals trigger alerts and incidents)
- **Operational → Physical**: AFFECTS (incidents impact infrastructure)

### Standards mappings

OCG maintains explicit mappings between its canonical model and each domain standard. Source records are never stored directly; all persistence uses canonical entity form. The mapping layer assigns IRIs, classifies entity types, promotes core fields, and places system-specific data into `extensions`.

## Consequences

### What this enables

- One stable canonical model serves all deployments. Entity identity is portable and vendor-neutral. A physical server can be queried by its canonical IRI regardless of which source system ingested it.
- Cross-domain queries (for example, "which services are affected by this load-balancer failure?") require no consumer-side join logic. OCG resolves them through the canonical identity and relationship model.
- Identity correlation is solved once for all consumers. Each consuming team does not need to implement its own normalization.
- When external standards evolve, only the corresponding mapping is updated. The core canonical model and all consumers remain stable.
- The public Schema Registry API stays independent of the underlying storage implementation.

### What this costs

- OCG must define, govern, and maintain its own canonical model and four domain-standard mappings. Maintaining these mappings is an ongoing responsibility.
- Post-ingest entity resolution adds implementation complexity. Identifier mapping and conflict resolution are explicit OCG responsibilities.
- Extension field governance requires discipline. Without enforcement, vendor-specific fields accumulate in the core model. This defeats the purpose of a canonical layer. Automated validation and regular audits are required controls.
- Field promotion from extensions to core requires documented policy and cross-implementer agreement.

### What this rules out

- Using industry standards as-is without a canonical layer. Consumers cannot independently join data across Redfish, YANG, and OpenTelemetry without custom logic; OCG centralizes this normalization.
- Storing source records directly in the graph. All persistence uses canonical entity form only.
