---
title: "ADR-004: Schema Artifacts for Operational Context Graph"
---

# ADR-004: Schema Artifacts for Operational Context Graph

## Context

The Operational Context Graph (OCG) requires schema artifacts to define canonical entities, enforce validation, track changes, and align with industry standards. OCG entities represent infrastructure, applications, and operational concepts as a directed labeled property graph.

Schema artifacts must support clear entity definitions, structural validation, lifecycle tracking, and semantic extension without redesign. They must be human-readable. Tooling availability, ecosystem maturity, and long-term viability are additional constraints.

## Decision

OCG uses **YAML + JSON Schema + JSON-LD Context** as the target schema artifact representation.

The implementation is incremental. The initial phase uses YAML + JSON Schema only. JSON-LD is introduced when a concrete requirement for semantic interoperability or linked-data representation emerges.

- **YAML** is the authoring format and the source of truth stored in Git. It is human-readable, Git-friendly, and supports inline comments.
- **JSON Schema** provides structural validation. YAML is transformed to JSON before validation. JSON is used for API consumption and storage.
- **JSON-LD contexts** (adopted incrementally) add a semantic layer by mapping entity properties to external vocabularies such as Dublin Core, QUDT, Redfish, AAS, and YANG. JSON-LD contexts are separate documents that augment entities without changing their structure.

The YAML→JSON converter tool and permitted YAML features (for example, whether anchors and aliases are allowed) are deferred to the implementation phase.

## Consequences

### What this enables

- YAML authoring maximizes readability and maintainability for schema architects, engineers, and operations teams. YAML diffs are readable in Git with minimal merge conflicts.
- JSON Schema is universally supported across all programming languages and platforms, with a mature validator ecosystem.
- JSON is native to REST APIs, databases, and message brokers.
- JSON-LD adoption is deferred until concrete semantic requirements emerge, avoiding upfront overhead while keeping the path open.
- When JSON-LD is adopted, OCG entities can reference Redfish, AAS, YANG, and other standards without lock-in to any single vocabulary.
- Schema files are versioned in Git. Entity instances declare which schema version they conform to.

### What this costs

- JSON Schema cannot enforce cross-field or relationship constraints (for example, "if `serverState` is `decommissioned`, `deployedApplications` must be empty"). Business logic validation must be handled separately.
- JSON Schema and JSON-LD tooling ecosystems are separate and must both be integrated into the build pipeline.
- JSON-LD contexts and property mappings must be kept in sync as external standards evolve.

### What this rules out

- RDF/OWL + SHACL as the primary schema technology for the current phase. Full semantic reasoning and native SPARQL querying are not provided by this decision. If those become concrete requirements, the project triggers an architecture assessment to determine whether additional semantic infrastructure is warranted. The current decision does not preclude that path.
