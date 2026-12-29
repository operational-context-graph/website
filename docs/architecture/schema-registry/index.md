---
title: Schema Registry
---

# Schema Registry

The _Schema Registry_ is the canonical source of the Operational Context Graph's data schema. It stores and versions
every entity type, identifier type, edge type, and source mapping as immutable schema artifacts.
The [Data Ingestion](../data-ingestion/index.md) component leverages these schema artifacts to normalize incoming data,
so all OCG data shares one governed vocabulary.

![Schema Registry Overview](diagrams/schema-registry-overview.drawio.svg)

Schema artifacts and releases are authored and versioned in a dedicated Git-based environment. The _Schema Registry_
imports published schema releases from the Collaborative Version Control System (e.g. GitHub) used for this schema
authoring environment.

## Components

The _Schema Release Importer_ is the governed write interface of the _Schema Registry_. It accepts a published schema
release, validates the complete release, stores its immutable data, and builds query indexes. The importer requires the
approval of a Data Center Intelligence Engineer for a schema change before it takes effect. The _Schema Introspection API_
exposes activated schema releases and their immutable schema artifacts through a read-only HTTP API.

Schema release import and activation is solely handled by the _Schema Release Importer_. The _Schema Introspection API_
reads pre-populated state and never imports, activates, repairs, or mutates schema releases.

## Data owned

The Schema Registry stores a number of schema artifact kinds. Together, they define the canonical data model used by the
OCG and explain how source data relates to that model.

| Artifact kind | Question it answers |
| --- | --- |
| JSON schema | What structure and values are valid in a data model? |
| JSON-LD context | Which external vocabulary terms describe data model properties? |
| Source mapping | How does a record from one source become a canonical record? |

All schema artifact kinds are immutable and versioned. A _Schema Release Manifest_ selects the exact revision of each
schema artifact that belongs to one data schema version.

The schema artifacts participate in one normalization and interpretation sequence in the
[Data Ingestion](../data-ingestion/index.md) component:

1. A source mapping transforms source fields and formats into an intermediate normalized observation.
2. JSON Schemas validate both source data and the resulting entities, identifiers, and edges.
3. JSON-LD contexts map canonical properties to external vocabulary IRIs.

This separation allows each concern to evolve independently. A source API field rename changes a source mapping. A
validation constraint changes a schema. An external vocabulary change updates a context.

### Schemas

A schema is a [JSON Schema Draft 2020-12](https://json-schema.org/draft/2020-12) document. It defines the allowed shape,
properties, value types, and validation constraints for data. JSON schemas are used to describe both source-specific data
structures and the canonical data model of the Operational Context Graph.

### JSON-LD contexts

A [JSON-LD](https://json-ld.org/) context assigns semantic identifiers to properties in canonical JSON data. It can map
a short property such as `name` to an Internationalized Resource Identifier (IRI) from an external vocabulary.

An illustrative context can contain:

```json
{
  "@context": {
    "name": "https://schema.org/name",
    "manufacturer": "https://schema.org/manufacturer"
  }
}
```

### Source mappings

A [source mapping](https://github.com/operational-context-graph/operational-context-graph/blob/main/services/schema-registry/docs/specifications/source-mapping-descriptor-v0.1.0.md)
describes how to transform records from one source system into the canonical data model of the OCG.

A source mapping can accommodate different execution engines and languages for defining the mapping logic.
The Operational Context Graph provides a small, declarative, domain-specific language (DSL) built on JSON as a default.

A source mapping supports mapping a single source record to multiple records of the canonical data model. For example,
a source entity could be mapped to an entity in the canonical model and additional edges representing relationships to
other entities.

Multiple source mappings can exist for the same source record type (i.e. a source schema in a specific version). Source
mappings support specifying conditions for when they should be applied to a source record, such as matching specific
field values or patterns.

Every source mapping records the target schema versions for the canonical records it produces. These values identify the
complete canonical data model against which the publisher validates the source mapping. A source mapping can require a
new revision when a later schema release renames a target property or changes its expected format.

### Release manifests

The [Schema Release Manifest](https://github.com/operational-context-graph/operational-context-graph/blob/main/services/schema-registry/docs/specifications/schema-release-manifest-v0.1.0.md)
is the main consistency and synchronization resource for a schema release. It describes a complete release without
embedding every document.

### Versioning model

The _Schema Registry_ supports four distinct notions of versioning.

| Identifier | Example | Meaning |
| --- | --- | --- |
| API version | `v1` | Version of the HTTP contract |
| Schema version | `2.4.0` | Semantic version of one complete data model release |
| Artifact revision | `01K4...` | Opaque immutable revision of one artifact |
| Content digest | `sha-256:...` | Digest of the exact stored artifact bytes |

The _schema version_ is the global version that consumers use to detect data model advancement. It follows semantic
versioning as stated above. Every published change creates a new schema version. This includes a context-only change
or an operational rollback. A rollback restores earlier artifact revisions in a new release. Its `MAJOR`, `MINOR`, or
`PATCH` increment follows the effective compatibility change from the current release. A schema version resolves to one
immutable release manifest. That release manifest identifies every artifact, association, and controlled dependency in
the release. The _Schema Registry_ never assigns the same schema version to different release manifests.

The _artifact revision_ binds a logical identifier, artifact kind, schema classification, media type, canonical
identifier, format metadata, and exact bytes. A change to any bound value creates a new revision. Several schema
releases can reuse one revision. Clients should treat the revision value as opaque.

The _content digest_ verifies bytes and supports content-addressed storage. A digest does not record approval,
publication time, or compatibility intent.

The Schema Registry never changes bytes behind an artifact revision or digest.

### Artifact identifiers

A _logical artifact_ is a named data-model definition that continues to exist across releases. The logical artifact is
not one stored file or one immutable revision. It represents the concept whose definition changes over time.

A _logical artifact type_ is the stable registry name for that logical artifact. Consumers use it to ask questions
such as:

- What is the `device` entity schema in release `2.4.0`?
- Which revisions of the `location` entity schema have existed?
- Which JSON-LD context is associated with the `device` schema?
- Which schemas refer to the `depends-on` edge schema?

All schema artifacts have a logical artifact type.

> [!NOTE]
> Throughout the documentation the _logical artifact type_ is sometimes also simply referred to as the _artifact type_.
> Both terms refer to the logical name / identifier for a schema artifact and are used interchangeably.

The logical artifact type does not change when the schema artifact content changes. For example, the `device` schema
can have revision `01K4...` in release `2.4.0` and revision `01K8...` in release `2.5.0`. Both revisions belong to the
logical artifact named `device`.

The examples describe data-model concepts rather than files:

- `device` identifies the schema that defines a device entity type.
- `location` identifies the schema that defines a location entity type.
- `depends-on` identifies the schema that defines a `DEPENDS_ON` edge type.

These names in this example are illustrative.

A logical artifact type must be unique within an artifact kind. The complete logical identity is the pair
`(artifact kind, logical type)`. For example, `(schema, device)` and `(context, device)` are different logical
artifacts. The first defines the valid JSON shape. The second maps properties to external vocabularies.

This distinction produces three levels of identity:

| Identity | Example | Stability |
| --- | --- | --- |
| Logical artifact type | `(schema, device)` | Stable for the lifetime of the concept |
| Artifact revision | `01K4Q7S2YV4B5MC7B8G8DCDR5F` | Immutable version of the artifact |
| Release selection | `2.4.0` selects revision `01K4...` | Mapping fixed by one release manifest |

## Architecture Decision Records

- ...
