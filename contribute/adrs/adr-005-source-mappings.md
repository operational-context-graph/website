---
title: "ADR-005: Source Mappings"
---

# ADR-005: Source Mappings

## Context

The Schema Registry stores every entity type, identifier type, edge type, and source mapping as immutable schema artifacts. Together, these define the Operational Context Graph (OCG) canonical data model and explain how source data relates to it.

A _source mapping_ is a schema artifact that describes how to transform records from one source system into the canonical data model. Both the source record and the canonical data model represent data in JSON format. A source mapping defines how to transform the JSON structure of a source record into the canonical model's JSON structure. The definition can include field path renames, value conversions, constants, and defaults. It also declares the canonical entity, identifier, or edge type the mapping produces. A single source record can produce multiple canonical records (for example, one entity and one or more relationship edges).

Multiple source mappings can exist for the same source record type, each with a condition that controls when it applies. The Schema Registry must specify how such source mappings are defined.

## Decision

Source mappings are defined using a custom OCG-owned domain-specific language (DSL). Each source mapping artifact consists of two files:

- A **JSON descriptor** that carries metadata: artifact identifier, format version, source schema reference, execution engine declaration (`language`, `languageVersion`, `executionProfile`), and references to the transformation program files with their SHA-256 digests.
- One or more **transformation program files** in the DSL format, each containing declarative mapping rules.

The DSL uses three existing standards for its building blocks:

- [JSONPath Query Expressions (RFC 9535)](https://www.rfc-editor.org/info/rfc9535/) to select and extract values from the source record.
- [JSON Pointers (RFC 6901)](https://www.rfc-editor.org/info/rfc6901/) to identify target locations in the output JSON document.
- [Common Expression Language (CEL)](https://cel.dev/) to evaluate conditions and perform value conversions.

Each transformation rule specifies a JSON Pointer `target` and exactly one of: a JSON literal, a JSONPath selector (`from`), or a CEL expression (`cel`). A mapping condition uses a CEL expression. Built-in transformation functions handle common conversions such as timestamp normalization.

The source mapping artifact descriptor declares the `engine` it targets. A different `language` value in the descriptor selects a different execution engine. The program files use the format for that language. This allows alternative transformation languages to be added later.

Applying a source mapping is deterministic. The execution engine compiles JSONPath selectors and CEL expressions once and reuses the compiled form across source records. It preserves JSON number values without losing large integers or decimal precision. It produces rule-level trace entries for complete field-level source-to-target lineage.

## Consequences

### What this enables

- The project owns and fully controls the DSL feature set, allowing the mapping language to be kept intentionally narrow and governed.
- The artifact descriptor design is extensible: additional transformation languages can be supported later by declaring a different engine without changing the descriptor structure.
- Complete field-level source-to-target lineage is built into the execution model. Every canonical record is attributable to a source mapping artifact ID, immutable artifact identity, and source record identity.
- Applying a mapping is deterministic and embeddable in Go without an external CLI or additional service call.
- The execution engine can enforce limits on execution time, recursion depth, output count, and output size.
- Schema authors can use existing JSON tooling (editors, linters, formatters) for the JSON-based DSL artifacts.

### What this costs

- Each source mapping is defined in two files (descriptor plus transformation program), which increases artifact management complexity.
- The project must build and maintain the DSL compiler, execution runtime, and validation tooling. A dedicated JSON Schema for the DSL is also required to improve editor support.
- Third-party dependency advisories in the `cel-go` dependency tree must be tracked and resolved as part of the standard release process.
- Limited existing developer tooling exists specifically for the OCG source mapping DSL compared with established languages such as jq or JSONata.

### What this rules out

- Using an off-the-shelf transformation language (Bloblang, jq via `gojq`, JSONata via `gnata`) as the sole execution engine. Each evaluated option introduced single-vendor or single-maintainer sustainability risks, or required building a hardened execution environment on top of the library API. The custom DSL centralizes that build effort under project control. The artifact format does not prevent introducing an additional engine for these languages later.
