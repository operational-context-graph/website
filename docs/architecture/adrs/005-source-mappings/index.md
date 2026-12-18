---
title: Source Mappings
lastUpdated: 2026-10-26
tags: ["adr"]
layout: doc
---

# Technology Decision: Source Mappings

## Context and Problem Statement

The Schema Registry is the canonical source of the Operational Context Graph's data schema. It stores and versions every
entity type, identifier type, edge type, and source mapping as immutable schema artifacts. Together, they define the
canonical data model used by the OCG and explain how source data relates to that model.

A _source mapping_ is a schema artifact that describes how to transform records from one source system into the canonical
data model of the OCG. Both the source record and the canonical data model represent data in JSON format. JSON schemas
are used to define the structure, types, and constraints of the data in both the source and canonical models. That is, a
source mapping defines how the JSON structure of the source record should be transformed (mapped) into the JSON structure
of the canonical data model. This mapping definition can include:

- Source field paths and their canonical property names.
- Source value formats and their canonical formats.
- Source units and their canonical units.
- Constants, defaults, or namespaced pass-through properties.
- The canonical entity, identifier, or edge type produced by the mapping.

Let's take for example this illustrative source record from an asset management system:

```json
{
  "asset": {
    "serial_no": "SN-42",
    "hostname": "db-01",
    "temperature_f": 86
  },
  "observed_at": "2026-09-23T08:15:00Z",
  "labels": {
    "site": "BER-1"
  }
}
```

Let's assume this source record should be transformed into the following canonical data model:

```json
{
  "entityType": "device",
  "identifiers": [
    {
      "type": "serial-number",
      "value": "SN-42"
    }
  ],
  "name": "db-01",
  "temperature": {
    "value": 30,
    "unit": "Cel"
  },
  "observedAt": "2026-09-23T08:15:00Z",
  "source": {
    "system": "example-cmdb"
  },
  "additionalProperties": {
    "site": "BER-1"
  }
}
```

A source mapping would need to describe how various fields are renamed, how the structure of the JSON object is changed,
which constants are added, which extra properties are copied, and how values are converted. A single source record can
be mapped to multiple records of the canonical data model. For example, a source entity could be mapped to an entity in
the canonical model and additional edges representing relationships to other entities.

Multiple source mappings can exist for the same source record type (i.e. a source schema in a specific version). Source
mappings must support specifying conditions for when they should be applied to a source record, such as matching specific
field values or patterns.

The Schema Registry needs to specify how such source mappings are defined. This decision record evaluates what existing
technologies, languages, and approaches can be leveraged for this purpose.

> [!NOTE]
> The given source record and the canonical data model are illustrative examples that describe how source mappings can
> be defined and applied using the different evaluated options. This decision record does not aim to define the final
> canonical data model itself.

## Related ADRs and Documents

- [Technology Selection Guidelines](../../../contribute/guidelines/technology-selection-guidelines.md)

## Decision Drivers

- The [Data Ingestion](../../data-ingestion/index.md) component consuming the source mapping artifacts and using them
  to transform source records into the canonical data model is written in Go. The chosen approach or technology to apply
  a source mapping to a source record should ideally be embeddable in Go. That is, the chosen approach preferably does
  not require executing an external CLI or calling an additional service.
- Applying a source mapping to a source record is deterministic and doesn't require network, file, environment, clock,
  or random access.
- The [Data Ingestion](../../data-ingestion/index.md) component should be able to control the execution environment of
  the source mapping, e.g., by being able to set limits for execution time, recursion depth, output count, and output
  size.
- Schema authors should be able to format, lint, test, and review source mapping artifacts without needing to run the
  [Data Ingestion](../../data-ingestion/index.md) component. A developer experience where the source mapping authoring
  can be supported by existing developer tooling (e.g. code editors, linters, formatters) is preferred to approaches
  where this has to be built from scratch.
- The engine applying a source mapping to a source record should be able to preserve JSON number values without silently
  losing large integers or decimal precision.
- The chosen approach or technology provides complete field-level source-to-target lineage. That is, the system can
  identify which source paths contribute to each target property, and dynamic/unknown contributions are explicit. Every
  record in the canonical data model is attributable to a source mapping artifact ID, immutable artifact identity, and
  source record identity.

## Considered Options

1. Source mappings are defined in an OCG-owned embedded domain-specific language using a declarative JSON format
   around existing standards. [JSONPath Query Expressions (RFC 9535)](https://www.rfc-editor.org/info/rfc9535/) are used
   for selecting and extracting JSON values from a source record, [JSON Pointers (RFC 6901)](https://www.rfc-editor.org/info/rfc6901/)
   are used for identifying target locations within the canonical JSON document, and the [Common Expression Language (CEL)](https://cel.dev/)
   is used to handle conditions and value conversions.
2. Source mappings are defined using the existing [Bloblang](https://docs.redpanda.com/connect/guides/bloblang/about/)
   language for mapping data.
3. Source mappings are defined using the existing [jq](https://github.com/jqlang/jq) JSON processor for querying and
   transforming JSON data.
4. Source mappings are defined using the existing [JSONata](https://jsonata.org/) JSON query and transformation language.

### Option 1: Custom OCG-defined domain-specific language

A source mapping consists of common metadata for the artifact (identifier, format version, source schema reference),
a condition stating when the mapping is applicable, and a set of declarative transformation rules defining the data
transformation logic.

The declarative JSON transformation rules are defined around existing standards.
[JSONPath Query Expressions (RFC 9535)](https://www.rfc-editor.org/info/rfc9535/) are used for selecting and extracting
JSON values from a source record, [JSON Pointers (RFC 6901)](https://www.rfc-editor.org/info/rfc6901/) are used for
identifying target locations within the canonical JSON document, and the [Common Expression Language (CEL)](https://cel.dev/)
is used to handle conditions and value conversions.

Each rule has a non-root RFC 6901 JSON Pointer to a `target` property in the canonical JSON document and exactly one of
a JSON literal, JSONPath selector, or CEL expression for the `value` of the `target` property. The execution engine for
source mappings constructs JSON objects and arrays through pointer semantics, distinguishes no JSONPath match from a
selected JSON `null`, copies assigned JSON values, and returns normalized diagnostics and rule-level trace entries for
source-to-target lineage.

```json
{
  "$schema": "https://schemas.example.org/ocg/source-mapping-artifact-1.0.json",
  "formatVersion": "1.0.0",
  "id": "example-cmdb-device",
  "sourceSchema": {"id": "example-cmdb-device", "revision": "01KABC"},
  "condition": {
    "cel": "$.asset.serial_no != null"
  },
  "transformations": [
    {
      "outputKind": "entity",
      "targetSchema": {"id": "device", "version": "2.4.0"},
      "cardinality": "one",
      "rules": [
        {"target": "/entityType", "value": "device"},
        {"target": "/identifiers", "value": [{"type": "serial-number"}]},
        {"target": "/identifiers/0/value", "from": "$.asset.serial_no", "required": true},
        {"target": "/name", "from": "$.asset.hostname", "required": true},
        {"target": "/temperature/value", "cel": "(double($.asset.temperature_f) - 32.0) * 5.0 / 9.0"},
        {"target": "/temperature/unit", "value": "Celsius"},
        {"target": "/observedAt", "from": "$.observed_at", "transform": "rfc3339-utc"},
        {"target": "/source/system", "value": "example-cmdb"},
        {"target": "/additionalProperties", "from": "$.labels"}
      ],
      "onMissing": "error"
    }
  ]
}
```

Each transformation into an entity or edge in canonical form defines its own set of mapping rules. A condition for when
all transformations in the source mapping should be applied to a source record can be defined using a CEL expression.

In addition to CEL expressions, built-in data transformation functions could be used to manipulate and convert source
data before it is assigned to the target properties. In the example above, the source mapping engine supports a built-in
transformation function `rfc3339-utc` which accepts a string value with a [RFC 3339](https://www.rfc-editor.org/info/rfc3339/)-formatted
timestamp and emits a normalized UTC timestamp string.

A source mapping compiler precompiles JSONPath selectors and CEL expressions once, then a compiled source mapping is
reused when applying it to source records.

The source mapping engine for compiling and executing source mappings is implemented with the help of the following
existing Go packages:

- [github.com/speakeasy-api/jsonpath](https://github.com/speakeasy-api/jsonpath), a full Go implementation of RFC 9535
  JSONPath Query Expressions
- [cel.dev/cel-go](https://pkg.go.dev/cel.dev/cel-go) ([source](https://github.com/cel-expr/cel-go)), the Go package for
  the Common Expression Language (CEL)

#### Functional fit

The custom OCG source mapping DSL is a deliberately small language for governed, immutable source-mapping artifacts.
That makes mapping intent, error locations, and most lineage inspectable. The compiler and execution engine for the
source mapping DSL can be purpose-built to meet all requirements w.r.t. production maturity, deterministic execution
behavior, and complete field-level source-to-target lineage.

Limited existing developer tooling is present for the custom source mapping language. Being a JSON-based embedded DSL,
existing JSON tooling such as editors, linters, and formatters can be leveraged, reducing the need to build specialized
tooling from scratch. But this tooling would need to be extended with e.g. a dedicated JSON Schema for the source mapping
DSL to provide better validation and authoring support.

#### Evaluation <!-- markdownlint-disable-line MD024 -->

| Category | Rating | Comment |
| --- | --- | --- |
| License & Legal Fit | ✅ | `jsonpath` and `cel-go` use Apache-2.0. The OCG-owned DSL has no upstream contribution agreement. |
| Security | ⚠️ | Neither dependency provides a verified security policy. The evaluated `cel-go` dependency tree includes a high-severity advisory. |
| Maintenance & Activity | ⚠️ | Both evaluated dependencies use pre-1.0 versions. Neither provides a documented LTS policy. |
| Community & Governance | ⚠️ | `jsonpath` lacks contribution guidance and published governance. CEL has governance material, but the composite option inherits those concerns. |
| Technical Fit & Quality | ⚠️ | The controlled DSL directly meets the mapping and lineage needs. The project must build the compiler, runtime, validation, and authoring support. The `jsonpath` documentation is limited. |
| Supply Chain & Transparency | ✅ | SPDX SBOMs are generated, dependency manifests are inspectable, and the sources are readable and version-pinnable. |
| Sustainability, Sovereignty & Exit | ✅ | The project controls the DSL and can replace its dependencies. While the funding and lifecycle commitments of the [github.com/speakeasy-api/jsonpath](https://github.com/speakeasy-api/jsonpath) dependency are not demonstrated, the library is an implementation for a clear-cut standard (RFC 9535) that can easily be replaced by another or a custom implementation if needed. |

A custom OCG-defined source mapping DSL provides full control over the mapping and lineage requirements, ensuring that
all aspects of the source-to-target transformation are inspectable and verifiable. Controlling the mapping feature set
allows the project to better understand and react to what typical data transformations are needed in the scope of the
project's data domain.

The custom DSL builds on existing JSON tooling and technologies, but the overall ownership and maintenance responsibility
of the language, compiler, and execution runtime remain with the project. For productive adoption, the project must invest
into updating dependencies for the `cel-go` dependency to mitigate the found high-severity advisory.

### Option 2: Bloblang

[Bloblang](https://docs.redpanda.com/redpanda-connect/guides/bloblang/about/), or `blobl` for short, is a language
designed for mapping data of a wide variety of forms and used for performing document mapping within the
[Redpanda Connect](https://docs.redpanda.com/connect/home/) data streaming service

Using Bloblang, each source mapping is defined as a JSON artifact descriptor that references text `.blobl` programs
whose SHA-256 digests are verified before compilation. The JSON artifact descriptor builds on the artifact metadata
introduced in Option 1.

```json
{
  "$schema": "https://schemas.example.org/ocg/source-mapping-artifact-1.0.json",
  "formatVersion": "1.0.0",
  "id": "example-cmdb-device",
  "sourceSchema": {"id": "example-cmdb-device", "revision": "01KABC"},
  "programs": {
    "condition": {
      "programRef": "example-cmdb-device-condition.blobl",
      "programDigest": "sha-256:14c45..."
    },
    "transformations": [
      {
        "outputKind": "entity",
        "cardinality": "one",
        "targetSchema": {"id": "device", "version": "2.4.0"},
        "programRef": "example-cmdb-device.blobl",
        "programDigest": "sha-256:35d30..."
      }
    ]
  }
}
```

```text
root.entityType = "device"
root.identifiers = [{"type": "serial-number", "value": this.asset.serial_no}]
root.name = this.asset.hostname
root.temperature.value = (this.asset.temperature_f - 32) * 5 / 9
root.temperature.unit = "Celsius"
root.observedAt = this.observed_at
root.source.system = "example-cmdb"
root.additionalProperties = this.labels
```

Each transformation into an entity or edge in canonical form is defined by its own Bloblang program. A condition for when
all transformations in the source mapping should be applied to a source record can be defined using a Bloblang expression.

Bloblang is designed to construct a new record through assignments to the document `root`. It includes path navigation,
arithmetic, conditionals, array mapping, error handling, and many conversion functions. This assignment-oriented syntax
maps naturally to source-to-canonical JSON construction.

The [`redpanda-data/benthos/v4/public/bloblang`](https://pkg.go.dev/github.com/redpanda-data/benthos/v4/public/bloblang)
Go package is used for parsing and executing Bloblang mappings. The execution environment supports configuring what
built-in Bloblang [functions](https://docs.redpanda.com/connect/guides/bloblang/functions/) and
[methods](https://docs.redpanda.com/connect/guides/bloblang/methods/) are available during execution. Additionally,
custom functions can be registered through function plugins to extend the capabilities of the Bloblang execution
environment.

#### Functional fit

Bloblang provides a highly expressive and flexible way to transform source data into the canonical data model. Schema
authors can leverage existing developer tooling in the Bloblang ecosystem, such as code editors, linters, and code
formatters, to define and maintain source mappings efficiently.

Execution of the Bloblang mappings requires a carefully configured execution environment, though, that includes only
functions and methods that meet the desired deterministic execution behavior and do not require network, file,
environment, clock, or random access. Additionally, the public mapping execution API of the Go package cannot be canceled
in-process. For productive adoption, a hardened execution environment would need to be built on top of the existing
execution API to enable the Data Ingestion component to fully control the execution environment of the source mapping,
including limiting execution time, recursion depth, output count, and output size.

#### Evaluation <!-- markdownlint-disable-line MD024 -->

| Category | Rating | Comment |
| --- | --- | --- |
| License & Legal Fit | ✅ | Benthos is MIT-licensed. |
| Security | ⚠️ | No security policy was verified for the library. The assessed release commit is signed. |
| Maintenance & Activity | ⚠️ | Recent releases and activity exist, but no documented LTS or support policy was found for the library. |
| Community & Governance | ⚠️ | Redpanda Data maintains the project. The documented contribution process is open, but this is a single-vendor governance risk. |
| Technical Fit & Quality | ✅ | Bloblang embeds in Go, has documented extension points, and directly supports document construction and controlled built-in functions. |
| Supply Chain & Transparency | ⚠️ | An SPDX SBOM is generated. The dependency set is large, and an advisory affects a transitive package used by the full repository. |
| Sustainability, Sovereignty & Exit | ⚠️ | MIT permits a fork and alternatives exist. Funding and governance remain tied to one vendor. |

Adopting Bloblang as the language and execution engine for source mappings brings the advantage of using an existing
language and execution runtime, reducing the ownership and maintenance efforts for the project. For productive adoption,
a hardened execution environment would need to be built on top of the existing execution API. The language and its
ecosystem are part of an existing data streaming offering governed by a single vendor (Redpanda Data), which introduces
risks around long-term sustainability, support, and potential vendor lock-in.

### jq

[jq](https://github.com/jqlang/jq) is a widely used JSON processor for querying and transforming JSON data. Similar to
the Bloblang approach, each source mapping is defined as a JSON artifact descriptor that references text `.jq` programs
whose SHA-256 digests are verified before compilation. The JSON artifact descriptor builds on the artifact metadata
introduced in Option 1.

```json
{
  "$schema": "https://schemas.example.org/ocg/source-mapping-artifact-1.0.json",
  "formatVersion": "1.0.0",
  "id": "example-cmdb-device",
  "sourceSchema": {"id": "example-cmdb-device", "revision": "01KABC"},
  "programs": {
    "condition": {
      "programRef": "example-cmdb-device-condition.jq",
      "programDigest": "sha-256:14c45..."
    },
    "transformations": [
      {
        "outputKind": "entity",
        "cardinality": "one",
        "targetSchema": {"id": "device", "version": "2.4.0"},
        "programRef": "example-cmdb-device.jq",
        "programDigest": "sha-256:17b32..."
      }
    ]
  }
}
```

```jq
{
  entityType: "device",
  identifiers: [{type: "serial-number", value: .asset.serial_no}],
  name: .asset.hostname,
  temperature: {value: ((.asset.temperature_f - 32) * 5 / 9), unit: "Celsius"},
  observedAt: .observed_at,
  source: {system: "example-cmdb"},
  additionalProperties: .labels
}
```

Each transformation into an entity or edge in canonical form is defined by its own `jq` program. A condition for when
all transformations in the source mapping should be applied to a source record can be defined using a `jq` expression.

The [gojq](https://github.com/itchyny/gojq) pure Go implementation of `jq` is used for executing `jq` queries and
transformations in the Data Ingestion component.

The `jq` transformation program is parsed into an abstract syntax tree (AST) by the `gojq` compiler, validated to ensure
that only an allowed subset of `jq` functions and constructs is used, and then compiled into reusable code for execution.
The `jq` language itself is expressive and allows complex transformations, but only safe and predictable constructs are
used within the Data Ingestion component. That is, supported advanced constructs like modules and imports, user-defined
functions, recursion, variables and bindings, indirect invocation, labels and breaks, or formatting directives, are not
allowed for use in OCG source mappings.

When compiling the `jq` program, the `gojq` compiler is configured to ensure that no filesystem-backed `jq` modules are
loaded, the process environment is not exposed, no external `jq` variables are registered, no application-specific
functions are injected, and inputs do not receive an external input stream.

When applying a `jq`-based transformation to a source record, the execution engine clones the JSON document of the source
record as `gojq` may normalize values in place.

`jq` does not inherently return “one JSON result.” A `jq` filter produces a stream of zero, one, or many result values.
The execution engine consumes the stream until completion, a native error occurred, the execution context was canceled,
or a configured output limit was reached.

The execution API of the `gojq` engine provides cooperative cancellation, but it does not isolate Go runtime crashes,
panics outside recovery boundaries, heap growth, or bugs that fail to observe the execution context promptly. For
productive adoption, a hardened implementation of an execution environment would need to be built to mitigate these
risks and ensure robust and reliable execution of `jq` transformations.

#### Functional fit

[jq](https://github.com/jqlang/jq) is a widely used JSON processor for querying and transforming JSON data with a compact
transformation syntax that is familiar to many developers. Schema authors can leverage existing developer tooling in the
`jq` ecosystem, such as code editors, linters, and code formatters, to define and maintain source mappings efficiently.

The `gojq` library provides a pure Go embedding with no `jq` executable dependency. The `gojq` library can compile source
mappings once and execute them multiple times efficiently. `jq`'s streaming response model naturally supports handling
of zero, one, or many resulting records, and the `gojq` library efficiently implements this streaming model through
context-aware iterator execution. The `gojq` compiler uses structural allowlisting and configuration rather than fragile
text filtering to prevent access to the environment, modules, or external input.

The `gojq` execution environment lacks a proper crash / heap isolation mechanism. For productive adoption, a hardened
execution environment would need to be built on top of the existing evaluation API.

The approach comes with some limitations, though. The `gojq` implementation differs from the native `jq` in
[various aspects](https://github.com/itchyny/gojq#difference-to-jq) and only supports a subset of the `jq` language. For
example, `gojq`’s numeric behavior is not identical to native `jq` or to lexical JSON preservation. Tests showed
that while the integer `9007199254740993` is preserved, the decimal spelling `1.10` is normalized to `1.1`, even through
the identity query `.`. This distinction matters because two JSON numbers can be numerically equal while having different
original lexical forms.

Additionally, arbitrary `jq` expressions do not provide dependable source-to-target lineage. The runtime diagnostics of
the `gojq` execution engine generally lack precise source and target paths.

#### Evaluation <!-- markdownlint-disable-line MD024 -->

| Category | Rating | Comment |
| --- | --- | --- |
| License & Legal Fit | ✅ | `gojq` is MIT-licensed. |
| Security | ⚠️ | No security policy was verified for the library. The assessed release commit is unsigned. |
| Maintenance & Activity | ⚠️ | Recent releases and activity exist, but the evaluated release is `0.12.19` and no documented LTS policy was found for the library. |
| Community & Governance | ❌ | Public evidence indicates a single-maintainer project without a written governance model. Lack of contribution guidance is a concern for a library. |
| Technical Fit & Quality | ⚠️ | `gojq` embeds cleanly in Go and has strong `jq` documentation. Lineage, lexical number preservation, and execution isolation require OCG-specific controls. |
| Supply Chain & Transparency | ⚠️ | An SPDX SBOM is generated and the source is readable. A low-severity transitive advisory need review. |
| Sustainability, Sovereignty & Exit | ❌ | The MIT license permits a fork and alternatives exist, but no visible funding or organizational backing was found for this load-bearing dependency. |

Adopting `gojq` as the language and execution engine for source mappings brings the advantage of using an existing
language and execution runtime, reducing the ownership and maintenance efforts for the project. For productive adoption,
a hardened execution environment would need to be built on top of the existing execution API.

The `gojq` library, which provides a pure Go implementation of the `jq` language, is currently a single-maintainer project
without visible funding or organizational backing. Adoption for productive usage would require the project to invest
in and secure long-term maintenance and sustainability for the `gojq` library.

### JSONata

Source mappings are defined using the [JSONata](https://jsonata.org/) JSON query and transformation language through
the [gnata](https://github.com/RecoLabs/gnata) Go implementation of JSONata. Similar to the Bloblang and `jq` approach,
each source mapping is defined as a JSON artifact descriptor that references text `.jsonata` programs whose SHA-256
digests are verified before compilation. The JSON artifact descriptor builds on the artifact metadata introduced in
Option 1.

```json
{
  "$schema": "https://schemas.example.org/ocg/source-mapping-artifact-1.0.json",
  "formatVersion": "1.0.0",
  "id": "example-cmdb-device",
  "sourceSchema": {"id": "example-cmdb-device", "revision": "01KABC"},
  "programs": {
    "condition": {
      "programRef": "example-cmdb-device-condition.jsonata",
      "programDigest": "sha-256:14c45..."
    },
    "transformations": [
      {
        "outputKind": "entity",
        "cardinality": "one",
        "targetSchema": {"id": "device", "version": "2.4.0"},
        "programRef": "example-cmdb-device.jsonata",
        "programDigest": "sha-256:2cd88..."
      }
    ]
  }
}
```

```text
{
  "entityType": "device",
  "identifiers": [{"type": "serial-number", "value": asset.serial_no}],
  "name": asset.hostname,
  "temperature": {"value": (asset.temperature_f - 32) * 5 / 9, "unit": "Celsius"},
  "observedAt": observed_at,
  "source": {"system": "example-cmdb"},
  "additionalProperties": labels
}
```

Each transformation into an entity or edge in canonical form is defined by its own JSONata program. A condition for when
all transformations in the source mapping should be applied to a source record can be defined using a JSONata expression.

The `gnata` library is used to compile the referenced `.jsonata` program into an executable form and execute it against
a source record using `gnata`'s context-aware evaluation engine. Evaluation of a JSONata program yields zero or one JSON
document, multiple result records are encoded as a JSON array, not a record stream like in `jq`. Before compilation, a
string-aware grammar gate validates that a source mapping only uses JSONata paths, literals, value construction,
arithmetic, comparisons, boolean operators, and conditionals while rejecting every variable, lambda, transform, range,
descendant wildcard, and indirect call.

#### Functional fit

JSONata is a lightweight query and transformation language for JSON data inspired by the location path semantics of
[XPath 3.1](https://www.w3.org/TR/xpath-31/). It supports sophisticated query expressions with minimal syntax, provides
built-in operators and functions for manipulating and combining data, and allows formatting query results into any JSON
output structure. Schema authors can leverage existing developer tooling in the JSONata ecosystem, such as code editors,
linters, and code formatters, to define and maintain source mappings efficiently.

The `gnata` library provides a pure Go implementation for the full JSONata 2.x specification, with a production-grade
streaming tier designed for evaluating thousands of expressions against millions of events per day with zero contention.
The `gnata` evaluation engine supports context-aware evaluation of JSONata expressions with cancellation and timeouts, but
it lacks a proper crash / heap isolation mechanism. For productive adoption, a hardened execution environment would need to
be built on top of the existing evaluation API.

Additionally, `gnata` supports registering user-defined functions that extend the [standard JSONata library](https://github.com/RecoLabs/gnata#standard-library-50-functions).

The `gnata` Go implementation targets exact parity with the JSONata reference implementation ([jsonata-js](https://github.com/jsonata-js/jsonata)).
[Some differences](https://github.com/RecoLabs/gnata#known-behavioral-differences-from-jsonata-js) between the Go and
JavaScript implementations exist, though. For example, the Go implementation better supports large integer precision
since Go's `json.Number` preserves full precision while JavaScript loses precision beyond 2^53 due to float64 rounding.
In every case `gnata`'s behavior is spec-correct or more correct than `jsonata-js`.

Arbitrary JSONata expressions do not yield dependable static source-to-target lineage. Native error messages retain
JSONata codes, but the public `gnata` evaluation API doesn't expose any source-span type.

#### Evaluation <!-- markdownlint-disable-line MD024 -->

| Category | Rating | Comment |
| --- | --- | --- |
| License & Legal Fit | ✅ | `gnata` is MIT-licensed. The appendix records a permitted license and a compatible DCO contribution process. |
| Security | ✅ | A security policy and private disclosure address exist. The assessed release commit is signed, but OpenSSF best-practice conformance was not verified. |
| Maintenance & Activity | ⚠️ | Recent activity exists, but the evaluated release is `0.5.0` and no documented LTS policy was found for the library. |
| Community & Governance | ⚠️ | The project has contribution guidance and a DCO process. RecoLabs is the visible governing organization, which creates a single-vendor risk. |
| Technical Fit & Quality | ✅ | The Go implementation embeds directly, documents guardrails and extension points, and makes telemetry opt-in through a caller-provided hook. |
| Supply Chain & Transparency | ⚠️ | An SPDX SBOM is generated and the vulnerability scan found no affected packages. |
| Sustainability, Sovereignty & Exit | ✅ | MIT permits a fork and the other evaluated languages provide an exit path. The visible funding model is limited to one organization. |

Adopting `JSONata` as the language and `gnata` as the execution engine for source mappings brings the advantage of using
an existing language and execution runtime, reducing the ownership and maintenance efforts for the project. For productive
adoption, a hardened execution environment would need to be built on top of the existing execution API. The language and
its ecosystem are governed by a single vendor (RecoLabs), which introduces risks around long-term sustainability, support,
and potential vendor lock-in.

## Decision

| Option | License | Security | Maintenance | Governance | Quality | Supply chain | Sustainability |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Custom OCG-defined DSL | ✅ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ✅ | ✅ |
| Bloblang | ✅ | ⚠️ | ⚠️ | ⚠️ | ✅ | ⚠️ | ⚠️ |
| `jq` through `gojq` | ✅ | ⚠️ | ⚠️ | ❌ | ⚠️ | ⚠️ | ❌ |
| JSONata through `gnata` | ✅ | ✅ | ⚠️ | ⚠️ | ✅ | ⚠️ | ✅ |

The decision is to define a custom domain-specific language (DSL) for source mappings (Option 1), tailored to the
specific needs and constraints of the project. This approach allows for precise control over the transformation
logic, better integration with the developed execution environment, and the ability to enforce project-specific
guardrails and conventions.

Bloblang and JSONata through the `gnata` library are established data transformation languages with their own ecosystems,
offering robust capabilities for handling complex data transformation tasks. But their implementations are governed by
single vendors, which introduces risks around long-term sustainability, support, and potential vendor lock-in. Of the two
options, `gnata` is the strongest single-vendor governed option and could be considered as an additional language and
execution engine for source mappings.

While `jq` is a powerful and widely used JSON query and transformation tool, its integration through the `gojq` library
brings the risk of a single-maintainer dependency, which rules it out as a viable option for the project at this point.

Yet, this decision does not intend to fully rule out any of the other options. Instead, the source mapping artifact
format is defined in a way that it can accommodate different execution engines and languages, allowing for flexibility
in choosing or evolving the transformation logic over time.

Every source mapping artifact defines the `engine` it is intended to be executed with, specifying the language used to
define the transformation logic, the language version, and the execution profile used by the execution engine. The
execution profile defines, for example, what custom, user-defined functions are allowed during the execution of the
transformation logic. This ensures that the transformation logic can be correctly interpreted and executed by the
appropriate engine. The actual transformation logic is contained within the referenced program files, which are
specified by the `programRef` fields and verified using the `programDigest` fields.

```json
{
  "$schema": "https://schemas.example.org/ocg/source-mapping-artifact-1.0.json",
  "formatVersion": "1.0.0",
  "id": "example-cmdb-device",
  "sourceSchema": {"id": "example-cmdb-device", "revision": "01KABC"},
  "engine": {
    "language": "ocg-dsl",
    "languageVersion": "1.0.0",
    "executionProfile": "ocg-custom-transformations"
  },
  "programs": {
    "condition": {
      "programRef": "example-cmdb-device-condition.ocgdsl",
      "programDigest": "sha-256:14c45..."
    },
    "transformations": [
      {
        "outputKind": "entity",
        "cardinality": "one",
        "targetSchema": {"id": "device", "version": "2.4.0"},
        "programRef": "example-cmdb-device-transformation.json",
        "programDigest": "sha-256:1ca92..."
      }
    ]
  }
}
```

```json
{
  "$schema": "https://schemas.example.org/ocg/ocg-source-mapping-dsl-1.0.json",
  "version": "1.0.0",
  "rules": [
    {"target": "/entityType", "value": "device"},
    {"target": "/identifiers", "value": [{"type": "serial-number"}]},
    {"target": "/identifiers/0/value", "from": "$.asset.serial_no", "required": true},
    {"target": "/name", "from": "$.asset.hostname", "required": true},
    {"target": "/temperature/value", "cel": "(double($.asset.temperature_f) - 32.0) * 5.0 / 9.0"},
    {"target": "/temperature/unit", "value": "Celsius"},
    {"target": "/observedAt", "from": "$.observed_at", "transform": "rfc3339-utc"},
    {"target": "/source/system", "value": "example-cmdb"},
    {"target": "/additionalProperties", "from": "$.labels"}
  ],
  "onMissing": "error"
}
```

Decoupling the data transformation programs from the source mapping artifact descriptor allows for different definition
formats for both artifacts. The source mapping descriptor is a JSON document defining the metadata of the mapping, i.e.,
identifiers, versions, the data schemas for the source and target records of the mapping, output kinds and cardinality,
etc. The transformation programs themselves are separate artifacts using the language-specific format. For the custom
OCG-defined DSL, this is another JSON document defining the transformation rules. For other transformation languages,
the format would follow the respective language's specification.

### Positive Consequences

- The project owns and fully controls the feature set of a simple data transformation language, allowing for tailored
  and optimized data transformations.
- The chosen source mapping artifact design allows for extensions with additional data transformation languages. The
  framework-provided transformation language is a simple default approach, and users of the framework can extend this
  with whatever additional transformation languages they require.

### Negative Consequences

- A source mapping artifact is always defined by two files, the source mapping descriptor and the transformation program,
  which increases the complexity of managing the artifacts. This aspect can be somewhat mitigated with the YAML-based
  authoring approach described in `TODO: link YAML-based authoring ADR`.
- Limited existing developer tooling is present for the custom source mapping language. Being a JSON-based embedded DSL,
  existing JSON tooling such as editors, linters, and formatters can be leveraged, reducing the need to build specialized
  tooling from scratch. But this tooling would need to be extended with e.g. a dedicated JSON Schema for the source
  mapping DSL to provide better validation and authoring support.

## Resources

- RFC 9535: [JSONPath: Query Expressions for JSON](https://www.rfc-editor.org/info/rfc9535/)
- RFC 6901: [JavaScript Object Notation (JSON) Pointer](https://www.rfc-editor.org/info/rfc6901/)
- [Common Expression Language (CEL)](https://cel.dev/)
- [Bloblang](https://docs.redpanda.com/connect/guides/bloblang/about/)
- [jq](https://github.com/jqlang/jq)
- [JSONata](https://jsonata.org/)

## Appendix

### Evaluation details for Option 1: Custom OCG-defined DSL

Evaluation covers the following packages:

- [speakeasy-api/jsonpath](https://github.com/speakeasy-api/jsonpath/tree/v0.6.3) `v0.6.3`
- [cel-expr/cel-go](https://github.com/cel-expr/cel-go/tree/v0.32.0) `v0.32.0`

<details>
  <summary>Click to expand</summary>

#### 1. License & Legal Fit <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-LICENSE-01` | ✅ | Both direct dependencies declare Apache-2.0 SPDX metadata in GitHub. |
| `FOSS-EVAL-LICENSE-02` | ✅ | Apache-2.0 is permitted by the project license policy. |
| `FOSS-EVAL-LICENSE-03` | ✅ | The OCG-owned DSL has no upstream contribution agreement. `cel-go` provides contribution guidance; no incompatible agreement was found. |
| `FOSS-EVAL-LICENSE-04` | ✅ | Apache-2.0 provides the standard patent grant. A project patent review remains required before adoption. |

#### 2. Security <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SECURITY-01` | ⚠️ | No `SECURITY.md` was found in the pinned `jsonpath` or `cel-go` library sources. |
| `FOSS-EVAL-SECURITY-02` | ⚠️ | OSV-Scanner and Grype identify high-severity `GO-2026-5970` in `golang.org/x/text` `v0.22.0` in the `cel-go` tree. The advisory fixes it in `v0.39.0`. |
| `FOSS-EVAL-SECURITY-03` | ✅ | GitHub verifies signatures for the commits targeted by `jsonpath` `v0.6.3` and `cel-go` `v0.32.0`. |
| `FOSS-EVAL-SECURITY-04` | ⚠️ | Local Scorecard results are `3.5` for `jsonpath` and `6.8` for `cel-go`. No Best Practices Badge or OSPS conformance was verified. This preferred criterion does not block adoption on its own. |

#### 3. Maintenance & Activity <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-MAINTENANCE-01` | ✅ | Both repositories have commits in the last 12 months. |
| `FOSS-EVAL-MAINTENANCE-02` | ✅ | Both projects publish versioned tags. |
| `FOSS-EVAL-MAINTENANCE-03` | ⚠️ | Recent issue and pull-request response times were not sampled. |
| `FOSS-EVAL-MAINTENANCE-04` | ⚠️ | `jsonpath` `v0.6.3` and `cel-go` `v0.32.0` are pre-1.0 load-bearing dependencies. |
| `FOSS-EVAL-MAINTENANCE-05` | ⚠️ | No documented LTS or deprecation policy was found for the libraries. |

#### 4. Community & Governance <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-GOVERNANCE-01` | ⚠️ | `cel-go` has a broad community. The `jsonpath` maintainer diversity was not demonstrated. |
| `FOSS-EVAL-GOVERNANCE-02` | ⚠️ | CEL publishes governance material. `jsonpath` is maintained by Speakeasy and has no published governance model. |
| `FOSS-EVAL-GOVERNANCE-03` | ⚠️ | `jsonpath` has no contribution guidance in the evaluated library source. |
| `FOSS-EVAL-GOVERNANCE-04` | ✅ | No non-OSI relicensing event was found for either dependency. |

#### 5. Technical Fit & Quality <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-QUALITY-01` | ✅ | A small OCG-owned rule model directly supports governed mappings and explicit lineage. |
| `FOSS-EVAL-QUALITY-02` | ✅ | The project owns extensions to the DSL and can control CEL declarations and JSONPath use. |
| `FOSS-EVAL-QUALITY-03` | ✅ | Both repositories contain tests. |
| `FOSS-EVAL-QUALITY-04` | ⚠️ | CEL is documented. `jsonpath` documentation is limited to installation, grammar, and a README. |
| `FOSS-EVAL-QUALITY-05` | ✅ | The DSL uses RFC 9535 JSONPath, RFC 6901 JSON Pointer, JSON, JSON Schema, and CEL. |
| `FOSS-EVAL-QUALITY-06` | ✅ | The embedded libraries do not require telemetry. |

#### 6. Supply Chain & Transparency <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SUPPLY-CHAIN-01` | ✅ | Syft generated SPDX SBOMs for both repositories. |
| `FOSS-EVAL-SUPPLY-CHAIN-02` | ✅ | Dependency manifests are inspectable. |
| `FOSS-EVAL-SUPPLY-CHAIN-03` | ✅ | Go modules are versioned and checksummed through `go.sum`; the artifact descriptor can also pin program content by SHA-256. |
| `FOSS-EVAL-SUPPLY-CHAIN-04` | ✅ | The inspected sources are readable. No unexplained install-time behavior applies to Go module consumption. |

#### 7. Sustainability, Sovereignty & Exit <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SUSTAINABILITY-01` | ⚠️ | No diversified funding model was verified for `jsonpath`; CEL organizational backing is visible but does not resolve the composite risk. |
| `FOSS-EVAL-SUSTAINABILITY-02` | ✅ | Apache-2.0 permits forks and the OCG controls the DSL implementation. |
| `FOSS-EVAL-SUSTAINABILITY-03` | ✅ | Bloblang, `gojq`, and `gnata` are documented alternatives; a mapping artifact migration can be implemented by the OCG compiler. |

**Tools used:** Scorecard, OSV-Scanner, Syft, Grype, Grant, and manual source inspection.

</details>

### Evaluation details for Option 2: Bloblang

The evaluation covers [redpanda-data/benthos](https://github.com/redpanda-data/benthos/tree/v4.81.0) `v4.81.0`.

<details>
  <summary>Click to expand</summary>

#### 1. License & Legal Fit <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-LICENSE-01` | ✅ | Benthos declares MIT SPDX metadata. |
| `FOSS-EVAL-LICENSE-02` | ✅ | MIT is permitted. |
| `FOSS-EVAL-LICENSE-03` | ✅ | The repository provides `CONTRIBUTING.md`; no incompatible CLA was found. |
| `FOSS-EVAL-LICENSE-04` | ✅ | MIT contains no restrictive patent claim. |

#### 2. Security <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SECURITY-01` | ⚠️ | No `SECURITY.md` was found in the evaluated library source. |
| `FOSS-EVAL-SECURITY-02` | ⚠️ | OSV-Scanner reports `GO-2026-5932` for `golang.org/x/crypto/openpgp`; the source scan does not establish that the selected Bloblang embedding imports that package. |
| `FOSS-EVAL-SECURITY-03` | ✅ | GitHub verifies the signature for the commit targeted by `v4.81.0`. |
| `FOSS-EVAL-SECURITY-04` | ⚠️ | Local Scorecard result is `5.4`; no Best Practices Badge or OSPS conformance was verified. |

#### 3. Maintenance & Activity <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-MAINTENANCE-01` | ✅ | The repository has meaningful recent commits. |
| `FOSS-EVAL-MAINTENANCE-02` | ✅ | The project publishes regular `v4` versioned tags and a changelog. |
| `FOSS-EVAL-MAINTENANCE-03` | ⚠️ | Recent issue and pull-request response times were not sampled. |
| `FOSS-EVAL-MAINTENANCE-04` | ✅ | `v4.81.0` is a stable release. |
| `FOSS-EVAL-MAINTENANCE-05` | ⚠️ | No formal LTS or support policy was found for the library. |

#### 4. Community & Governance <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-GOVERNANCE-01` | ⚠️ | Multiple contributors exist, but organizational diversity was not verified. |
| `FOSS-EVAL-GOVERNANCE-02` | ⚠️ | Redpanda Data visibly maintains the project. No independent foundation governance was found. |
| `FOSS-EVAL-GOVERNANCE-03` | ✅ | `CONTRIBUTING.md` documents an open contribution process. |
| `FOSS-EVAL-GOVERNANCE-04` | ✅ | No non-OSI relicensing event was found. |

#### 5. Technical Fit & Quality <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-QUALITY-01` | ✅ | Bloblang constructs JSON documents and supports the required mapping operations. |
| `FOSS-EVAL-QUALITY-02` | ✅ | Documented function plugins allow controlled extensions without a fork. |
| `FOSS-EVAL-QUALITY-03` | ✅ | The repository contains automated workflows and tests. |
| `FOSS-EVAL-QUALITY-04` | ✅ | Redpanda Connect publishes user documentation for Bloblang functions and methods. |
| `FOSS-EVAL-QUALITY-05` | ✅ | The embedded Go library consumes and produces standard JSON. |
| `FOSS-EVAL-QUALITY-06` | ✅ | Bloblang execution does not require telemetry; the embedding can exclude network-capable functions. |

#### 6. Supply Chain & Transparency <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SUPPLY-CHAIN-01` | ✅ | Syft generated an SPDX SBOM. |
| `FOSS-EVAL-SUPPLY-CHAIN-02` | ⚠️ | The 75-package dependency set is inspectable, but license metadata is unresolved and `GO-2026-5932` requires reachability analysis. |
| `FOSS-EVAL-SUPPLY-CHAIN-03` | ✅ | Go modules use versioned checksums in `go.sum`; the descriptor pins program content with SHA-256. |
| `FOSS-EVAL-SUPPLY-CHAIN-04` | ✅ | The inspected source is readable and Go module consumption has no install script. |

#### 7. Sustainability, Sovereignty & Exit <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SUSTAINABILITY-01` | ⚠️ | Redpanda Data is visible organizational backing, but diversified funding was not verified. |
| `FOSS-EVAL-SUSTAINABILITY-02` | ✅ | MIT permits forks and the Go build uses open tooling. |
| `FOSS-EVAL-SUSTAINABILITY-03` | ✅ | The custom DSL, `gojq`, and `gnata` provide alternatives. Program source remains portable text. |

**Tools used:** Scorecard, OSV-Scanner, Syft, Grype, Grant, and manual source inspection.

</details>

### Evaluation details for Option 3: `jq` through `gojq`

The evaluation covers [itchyny/gojq](https://github.com/itchyny/gojq/tree/v0.12.19) `v0.12.19`.

<details>
  <summary>Click to expand</summary>

#### 1. License & Legal Fit <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-LICENSE-01` | ✅ | `gojq` declares MIT SPDX metadata. |
| `FOSS-EVAL-LICENSE-02` | ✅ | MIT is permitted. |
| `FOSS-EVAL-LICENSE-03` | ✅ | No CLA or DCO terms were found because no contribution agreement is published. |
| `FOSS-EVAL-LICENSE-04` | ✅ | MIT contains no restrictive patent claim. |

#### 2. Security <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SECURITY-01` | ⚠️ | No `SECURITY.md` or private disclosure channel was found for the library. |
| `FOSS-EVAL-SECURITY-02` | ✅ | The scan reports only low-severity `GO-2026-5024` in `golang.org/x/sys` and no critical or high finding. |
| `FOSS-EVAL-SECURITY-03` | ⚠️ | The commit targeted by `v0.12.19` is unsigned in GitHub. |
| `FOSS-EVAL-SECURITY-04` | ⚠️ | Local Scorecard result is `6.5`; no Best Practices Badge or OSPS conformance was verified. |

#### 3. Maintenance & Activity <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-MAINTENANCE-01` | ✅ | The repository has commits in the last 12 months. |
| `FOSS-EVAL-MAINTENANCE-02` | ✅ | The project publishes versioned tags and a changelog. |
| `FOSS-EVAL-MAINTENANCE-03` | ⚠️ | Recent issue and pull-request response times were not sampled. |
| `FOSS-EVAL-MAINTENANCE-04` | ⚠️ | The evaluated release is `0.12.19`; it is widely used but remains pre-1.0. |
| `FOSS-EVAL-MAINTENANCE-05` | ⚠️ | No documented LTS or deprecation policy was found for the library. |

#### 4. Community & Governance <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-GOVERNANCE-01` | ❌ | The repository is publicly maintained by one account. Additional active maintainers were not demonstrated. |
| `FOSS-EVAL-GOVERNANCE-02` | ❌ | No foundation affiliation or written governance model was found. |
| `FOSS-EVAL-GOVERNANCE-03` | ⚠️ | No `CONTRIBUTING.md` or documented open contribution process was found for the library. |
| `FOSS-EVAL-GOVERNANCE-04` | ✅ | No non-OSI relicensing event was found. |

#### 5. Technical Fit & Quality <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-QUALITY-01` | ⚠️ | `gojq` solves JSON transformation, but the project must restrict language features and add lineage and process isolation. |
| `FOSS-EVAL-QUALITY-02` | ⚠️ | The embedding API is available, but the evaluated design deliberately disallows injected application functions. |
| `FOSS-EVAL-QUALITY-03` | ✅ | The repository contains tests and automated workflows; local Scorecard reports a fuzzing score of `10`. |
| `FOSS-EVAL-QUALITY-04` | ✅ | The README documents usage, embedding, differences from native `jq`, and building. |
| `FOSS-EVAL-QUALITY-05` | ✅ | `jq` is an open JSON transformation language. |
| `FOSS-EVAL-QUALITY-06` | ✅ | The default `gojq` environment does not expose operating-system environment variables. Telemetry is not required. |

#### 6. Supply Chain & Transparency <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SUPPLY-CHAIN-01` | ✅ | Syft generated an SPDX SBOM. |
| `FOSS-EVAL-SUPPLY-CHAIN-02` | ⚠️ | Dependencies are inspectable. The scan found low-severity `GO-2026-5024`, and SBOM license metadata is unresolved. |
| `FOSS-EVAL-SUPPLY-CHAIN-03` | ✅ | The Go module is versioned and checksum-pinnable; mapping programs also use SHA-256 descriptors. |
| `FOSS-EVAL-SUPPLY-CHAIN-04` | ✅ | The inspected source is readable and Go module consumption has no install script. |

#### 7. Sustainability, Sovereignty & Exit <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SUSTAINABILITY-01` | ❌ | No visible funding model or organizational backing was found. |
| `FOSS-EVAL-SUSTAINABILITY-02` | ✅ | MIT permits forks and the project builds with Go and open tooling. |
| `FOSS-EVAL-SUSTAINABILITY-03` | ✅ | The custom DSL, Bloblang, and JSONata provide practical alternatives. |

**Tools used:** Scorecard, OSV-Scanner, Syft, Grype, Grant, and manual source inspection.

</details>

### Evaluation details for Option 4: JSONata through `gnata`

The evaluation covers [RecoLabs/gnata](https://github.com/RecoLabs/gnata/tree/v0.5.0) `v0.5.0`.

<details>
  <summary>Click to expand</summary>

#### 1. License & Legal Fit <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-LICENSE-01` | ✅ | `gnata` declares MIT SPDX metadata. |
| `FOSS-EVAL-LICENSE-02` | ✅ | MIT is permitted. |
| `FOSS-EVAL-LICENSE-03` | ✅ | `CONTRIBUTING.md` requires a DCO sign-off, which is compatible with the project contribution model. |
| `FOSS-EVAL-LICENSE-04` | ✅ | MIT contains no restrictive patent claim. |

#### 2. Security <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SECURITY-01` | ✅ | `SECURITY.md` defines private disclosure through `security@reco.ai` and the release-only fix policy. |
| `FOSS-EVAL-SECURITY-02` | ✅ | OSV-Scanner and Grype found no affected package in the evaluated repository scan. |
| `FOSS-EVAL-SECURITY-03` | ✅ | GitHub verifies the signature for the commit targeted by `v0.5.0`. |
| `FOSS-EVAL-SECURITY-04` | ⚠️ | Local Scorecard result is `5.5`; no Best Practices Badge or OSPS conformance was verified. |

#### 3. Maintenance & Activity <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-MAINTENANCE-01` | ✅ | The repository has recent human-authored commits. |
| `FOSS-EVAL-MAINTENANCE-02` | ⚠️ | Versioned releases exist but the project is new and release cadence is not established. |
| `FOSS-EVAL-MAINTENANCE-03` | ⚠️ | Recent issue and pull-request response times were not sampled. |
| `FOSS-EVAL-MAINTENANCE-04` | ⚠️ | The evaluated release is `0.5.0`, which needs a written production-stability justification. |
| `FOSS-EVAL-MAINTENANCE-05` | ⚠️ | No documented LTS or deprecation policy was found for the library. |

#### 4. Community & Governance <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-GOVERNANCE-01` | ⚠️ | More than one contributor may exist, but active maintainer and organizational diversity were not demonstrated. |
| `FOSS-EVAL-GOVERNANCE-02` | ⚠️ | RecoLabs is the visible governing organization. No independent foundation governance was found. |
| `FOSS-EVAL-GOVERNANCE-03` | ✅ | `CONTRIBUTING.md` documents contributions and DCO sign-off. |
| `FOSS-EVAL-GOVERNANCE-04` | ✅ | No non-OSI relicensing event was found. |

#### 5. Technical Fit & Quality <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-QUALITY-01` | ✅ | `gnata` embeds JSONata in Go and supports structured JSON output. |
| `FOSS-EVAL-QUALITY-02` | ✅ | The project documents custom-function registration without a fork. |
| `FOSS-EVAL-QUALITY-03` | ✅ | The repository contains automated workflows and tests. |
| `FOSS-EVAL-QUALITY-04` | ✅ | The README documents embedding tiers, streaming, guardrails, extensions, compatibility, and known differences. |
| `FOSS-EVAL-QUALITY-05` | ✅ | JSONata is an open JSON query and transformation language. |
| `FOSS-EVAL-QUALITY-06` | ✅ | Metrics require an explicit caller-provided hook; no telemetry runs by default. |

#### 6. Supply Chain & Transparency <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SUPPLY-CHAIN-01` | ✅ | Syft generated an SPDX SBOM. |
| `FOSS-EVAL-SUPPLY-CHAIN-02` | ⚠️ | Dependencies are inspectable and the scan found no vulnerability. |
| `FOSS-EVAL-SUPPLY-CHAIN-03` | ✅ | Go modules are versioned and checksum-pinnable; mapping programs use SHA-256 descriptors. |
| `FOSS-EVAL-SUPPLY-CHAIN-04` | ✅ | The inspected Go source is readable and has no applicable install script. |

#### 7. Sustainability, Sovereignty & Exit <!-- markdownlint-disable-line MD024 -->

| Criterion | Rating | Evidence |
| --- | --- | --- |
| `FOSS-EVAL-SUSTAINABILITY-01` | ⚠️ | RecoLabs provides visible organizational backing, but diversified funding was not verified. |
| `FOSS-EVAL-SUSTAINABILITY-02` | ✅ | MIT permits forks and the project uses open Go tooling. |
| `FOSS-EVAL-SUSTAINABILITY-03` | ✅ | The custom DSL, Bloblang, and `gojq` provide alternatives. JSON mapping artifacts can be reimplemented in another engine. |

**Tools used:** Scorecard, OSV-Scanner, Syft, Grype, Grant, and manual source inspection.

</details>
