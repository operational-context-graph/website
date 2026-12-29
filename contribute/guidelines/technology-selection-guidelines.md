---
title: Technology Selection Guidelines
lastUpdated: 2026-07-22
tags: ["guidelines"]
layout: doc
---

# Technology Selection Guidelines

This document defines the guardrails for selecting Open Source technologies - libraries, frameworks, tools, services,
and infrastructure components - in the publicly-funded Apeiro Operational Context Graph project. It defines what "good
enough to adopt" means, how licenses are evaluated, and what tooling can be used to support the evaluation.

The guidelines apply to every new runtime dependency, build-time tool, and service the project takes on. Existing
dependencies are reviewed during renewals (major version bumps, license changes, replacements).

## Scope & Guiding Principles

As a publicly-funded project, we operate under stricter constraints than a typical commercial codebase. The following
principles frame every selection decision:

- **Digital sovereignty:** Prefer components governed by independent foundations or multi-organization communities over
  single-vendor projects. Avoid dependencies that create irreversible ties to a specific jurisdiction, cloud, or vendor.
- **Auditable supply chain:** Every dependency must be identifiable (SPDX ID, package coordinates, version, hash) and,
  where practical, verifiable (signed releases, reproducible builds, SBOM entry).
- **Sustainable maintenance:** A component we adopt is a component we are prepared to keep patched, fork if necessary,
  or replace on a defined timeline. There is no "install and forget" tier.

## Evaluation Criteria

Every candidate is assessed against the seven categories below. Each category can be rated **Pass / Concern / Fail**. A
**Fail** on any category blocks adoption without an exception; two or more **Concerns** trigger extended review.

The categories are consolidated from the [OpenSSF Concise Guide for Evaluating Open Source Software](https://best.openssf.org/Concise-Guide-for-Evaluating-Open-Source-Software),
[CHAOSS](https://chaoss.community/kbtopic/all-metrics/) community-health metrics, CNCF graduation criteria, and
public-sector guidance from the EU, UK, France, Germany, and Italy.

Each category defines a set of concrete criteria. These criteria are not exhaustive; they are a starting point for the
evaluation, and a technology evaluation may add criteria as needed. Each criterion should be assessed individually, and
the final category rating should reflect the overall assessment of all criteria in that category.

### 1. License & Legal Fit

- `FOSS-EVAL-LICENSE-01`: The Open Source technology must be under an [OSI-approved](https://opensource.org/licenses)
  or FSF-Free license, declared in a machine-readable form (SPDX identifier in source files or `LICENSE` at repository
  root; ideally [REUSE](https://reuse.software/)-conformant).
- `FOSS-EVAL-LICENSE-02`: The technology's license must be compatible with the project's outbound license (see
  [License Policy](#license-policy) below).
- `FOSS-EVAL-LICENSE-03`: The technology must not require a _Contributor License Agreement_ or define
  _Developer Certificate of Origin_ terms that assign rights in a way incompatible with the project's contribution
  model.
- `FOSS-EVAL-LICENSE-04`: The technology must not introduce any patent claims retained by the upstream project that
  would restrict use by public administrations.

### 2. Security

- `FOSS-EVAL-SECURITY-01`: The technology must have a published security policy (`SECURITY.md`), a documented
  private disclosure channel, and evidence of past CVEs being handled (advisories issued, patched releases, backports
  where applicable).
- `FOSS-EVAL-SECURITY-02`: The technology must have no unresolved critical or high-severity vulnerabilities from the
  last 12 months for the version intended to be consumed.
- `FOSS-EVAL-SECURITY-03`: If the technology provides releases, signed artifacts ([Sigstore](https://www.sigstore.dev/),
  GPG, npm provenance, or PyPI attestations) must be available.
- `FOSS-EVAL-SECURITY-04`: [OpenSSF Best Practices Badge](https://www.bestpractices.dev/) at _passing_ or better, or
  conformance with the [OpenSSF Baseline (OSPS Baseline)](https://baseline.openssf.org/) is preferred (but not
  mandatory).

### 3. Maintenance & Activity

- `FOSS-EVAL-MAINTENANCE-01`: The technology must have meaningful commit activity in the last 12 months (not just
  dependency bumps by bots).
- `FOSS-EVAL-MAINTENANCE-02`: The technology must have regular, versioned releases with semantic versioning respected
  (or a clearly documented equivalent).
- `FOSS-EVAL-MAINTENANCE-03`: Issue and pull request response times are reasonable - a rough guide is a median first
  response under 30 days for security-relevant issues.
- `FOSS-EVAL-MAINTENANCE-04`: The version intended for use is a stable release (no `0.x` for load-bearing
  dependencies without a written justification; no alpha/beta/release candidates).
- `FOSS-EVAL-MAINTENANCE-05`: The technology must have a documented deprecation and long-term-support policy if used
  for load-bearing components.

### 4. Community & Governance

- `FOSS-EVAL-GOVERNANCE-01`: The technology must have more than one active maintainer, ideally from more than one
  organization (bus factor / [CHAOSS Elephant Factor](https://github.com/chaoss/wg-risk/blob/main/focus-areas/business-risk/elephant-factor.md) > 1).
  A quick heuristic: inspect the commit log and check if the committer email domains span multiple organizations.
- `FOSS-EVAL-GOVERNANCE-02`: The technology should be foundation-hosted or governed by a transparent, written model.
  A codebase maintained only by employees of a single company is a lock-in risk: the company can (and, as HashiCorp,
  Redis, and Elastic have shown, does) change the license unilaterally. Single-vendor projects should be avoided (and
  must be scored as a **Concern**) and need to be re-evaluated if the vendor's license stance or ownership changes.
- `FOSS-EVAL-GOVERNANCE-03`: The technology's contribution process is documented (`CONTRIBUTING.md`) and open to
  external contributors. If we may need to contribute upstream fixes ourselves, the project's willingness to accept
  contributions is part of the assessment.
- `FOSS-EVAL-GOVERNANCE-04`: The technology must have no history of license relicensing to a source-available or
  non-OSI license in the last 3 years without a maintained OSI-licensed fork.

### 5. Technical Fit & Quality

- `FOSS-EVAL-QUALITY-01`: The technology solves a real problem the project has, not a hypothetical one. Prefer proven
  building blocks over novel ones. If the technology offers significantly more than we need, can the extra surface be
  disabled or excluded securely? Over-scoped dependencies expand the vulnerability surface without adding value.
- `FOSS-EVAL-QUALITY-02`: The technology provides clear extension points where we need them, so we can adapt without
  forking.
- `FOSS-EVAL-QUALITY-03`: Test coverage is visible in CI; releases are gated on passing the test suite. Ideally,
  coverage against new features is measured, not just asserted.
- `FOSS-EVAL-QUALITY-04`: Comprehensive and current documentation is itself a signal of a healthy project.
  Look for both:
  - _User documentation_ detailing installation, configuration, secure defaults, upgrade paths, and typical operations
    of the technology.
  - _Developer documentation_ including a complete API reference, a guide to writing extensions (if applicable), and
    contribution guidelines for anyone who might need to send a patch upstream.
- `FOSS-EVAL-QUALITY-05`: The technology uses open standards where relevant (protocols, file formats, wire formats).
- `FOSS-EVAL-QUALITY-06`: The technology must not require mandatory telemetry that cannot be disabled without patching.

### 6. Supply Chain & Transparency

- `FOSS-EVAL-SUPPLY-CHAIN-01`: The technology publishes or can be reduced to a valid Software Bill of Materials
  (SBOM) in [SPDX](https://spdx.dev/) format.
- `FOSS-EVAL-SUPPLY-CHAIN-02`: Transitive dependencies of the technology are inspectable and pass the same criteria
  at a proportional level of scrutiny.
- `FOSS-EVAL-SUPPLY-CHAIN-03`: The build of the technology is reproducible where the ecosystem supports it; otherwise
  it must be possible to pin a specific build by hash (lockfile, checksum, or content-addressed reference).
- `FOSS-EVAL-SUPPLY-CHAIN-04`: The technology must not include obfuscated code and should not have unexplained
  install scripts.

### 7. Sustainability, Sovereignty & Exit

- `FOSS-EVAL-SUSTAINABILITY-01`: The funding model of the technology is visible and diversified (foundation,
  [Sovereign Tech Agency](https://www.sovereign.tech/), [OpenSSF Alpha-Omega](https://alpha-omega.dev/),
  [GitHub Secure Open Source Fund](https://github.com/open-source/github-secure-open-source-fund), Open Collective, or
  comparable), or the maintainers' organizational backing is documented.
- `FOSS-EVAL-SUSTAINABILITY-02`: The source code of the technology is forkable in practice: the license permits
  forking, the codebase can be built without proprietary tooling, and the community would tolerate a fork if governance
  failed.
- `FOSS-EVAL-SUSTAINABILITY-03`: An exit path exists: an equivalent alternative (or a plan to build one) is
  identified and documented in the ADR.

## License Policy

An Open Source license is a legal agreement that grants the recipient of a piece of software the right to use, modify,
and distribute that piece of software. The copyright holder still owns the code, but the license sets the terms under
which everyone else may work with it.

The purpose of the license is to define the obligations of the recipient. It states what they must do in return for
these rights, for example, keep a copyright notice, publish their changes, or release their own code under the same
terms.

Non-compliance with an Open Source license (even a permissive one) can lead to litigation and remediation costs,
negative impact on delivery timelines, reduced functionality when a component must be ripped out at short notice,
and reputational damage. Adoption of an Open Source technology is a compliance commitment for the full lifecycle of the
adopted technology, not just the moment of first use.

The license of an Open Source technology is a key selection criterion, not a footnote. This section defines how licenses
are assessed and categorized and what licenses are acceptable for adoption in the project.

> [!IMPORTANT]
> Under existing intellectual-property law, software is not open source until its rights-holder makes it so with a
> license. In the absence of a declared license, we have no rights to use, copy, modify, or distribute the code ("no
> license, no rights").

### Families of Open Source licenses

Open Source licenses fall into three families with sharply different consequences for software distribution. Each family
has a risk rating. This risk is not a measure of the license's legality or validity (all OSI-approved licenses are
legally valid), but of the obligations the license imposes and how we distribute the component.

| Family | Rating | Description | Examples |
| --- | --- | --- | --- |
| **Permissive** | Low risk | Require a copyright notice in the distribution. Code can be used, modified, and distributed for any purpose. Modifications and derivative works allowed without contributing them back. No warranties. | Apache-2.0, MIT, BSD-2-Clause, BSD-3-Clause, ISC |
| **Recursive** _(weak / file-level copyleft)_ | Medium risk | Sufficient distribution rights, but modifications to the licensed code must be published under the same license. Reciprocity is scoped to the licensed files or library, not the whole product. Right to ship source or binary retained. | MPL-2.0, EPL-2.0, CDDL-1.0, Artistic-2.0, LGPL-2.1 / LGPL-3.0 |
| **Strong copyleft** | High risk | Depending on how the component is integrated, the license may require proprietary code using the Open Source component to be released under the same terms — royalty-free. Distribution of code under GPL/LGPL/AGPL may extend to proprietary code linked into it. | GPL-2.0, GPL-3.0, LGPL when statically linked, AGPL-3.0 |

> [!NOTE]
> While the Operational Context Graph framework is not a proprietary product with a proprietary code base, one goal of
> the project is that commercial products can use the Open Source Operational Context Graph framework without being forced
> to release their proprietary code under a copyleft license. Therefore the risk rating above also considers the dimension
> of what implications the license has for commercial products that may use the Open Source Operational Context Graph
> framework.

The risk of a license also depends on the distribution channel: The copyleft obligations of recursive and strong-copyleft
licenses are typically only triggered on distribution. The more control we retain over the environment where the component
runs, the lower the effective risk:

```mermaid
graph LR
    subgraph Risk["Copyleft risk increases →"]
        direction LR
        A[Internal Use] --> B[Own Cloud Service]
        B --> C[Third-Party Hosted Cloud]
        C --> D[On-Premise Distribution]
    end

    style A fill:#d4edda,stroke:#28a745,color:#000
    style B fill:#fff3cd,stroke:#ffc107,color:#000
    style C fill:#ffe0b2,stroke:#ff9800,color:#000
    style D fill:#f8d7da,stroke:#dc3545,color:#000
```

For example, a GPL library used only inside an internal tool has a different risk profile from the same library shipped
in a customer-deployable binary. AGPL is the exception: its Section 13 network-use clause converts even a hosted service
into a "distribution" for copyleft purposes.

### License evaluation rules

The categories below apply the three-family model to this project's context.

#### Permitted

Permissive, OSI-approved licenses that are rated Bronze or better on the [Blue Oak Council list](https://blueoakcouncil.org/list)
are allowed by default, no further legal review is required.

Examples:

- [Apache License 2.0](https://spdx.org/licenses/Apache-2.0.html) (Apache-2.0)
- [BSD 2-Clause "Simplified" License](https://spdx.org/licenses/BSD-2-Clause.html) (BSD-2-Clause),
  [BSD 3-Clause "New" or "Revised" License](https://spdx.org/licenses/BSD-3-Clause.html) (BSD-3-Clause)
- [MIT](https://spdx.org/licenses/MIT.html), [ISC](https://spdx.org/licenses/ISC.html), [Zlib](https://spdx.org/licenses/Zlib.html)
- [Unlicense](https://spdx.org/licenses/Unlicense.html)

#### Restricted

Licenses with weak or strong copyleft. Permitted for standalone tools and developer utilities that are not distributed.
The Architecture Decision Record (ADR) detailing the technology decision needs to explicitly document that the component
is not distributed.

Examples:

- [Mozilla Public License 2.0](https://spdx.org/licenses/MPL-2.0.html) (MPL-2.0)
- [Eclipse Public License 2.0](https://spdx.org/licenses/EPL-2.0.html) (EPL-2.0)
- [Common Development and Distribution License 1.0](https://spdx.org/licenses/CDDL-1.0.html) (CDDL-1.0)
- [Artistic License 2.0](https://spdx.org/licenses/Artistic-2.0.html) (Artistic-2.0)
- [GNU General Public License v2.0](https://spdx.org/licenses/GPL-2.0.html) (GPL-2.0), [GNU General Public License v3.0](https://spdx.org/licenses/GPL-3.0.html) (GPL-3.0), including `-or-later` variants
- [GNU Affero General Public License v3.0](https://spdx.org/licenses/AGPL-3.0.html) (AGPL-3.0)

#### Strictly prohibited

- Non-OSI "source-available" licenses: [Server Side Public License](https://spdx.org/licenses/SSPL-1.0.html) (SSPL),
  [Business Source License](https://spdx.org/licenses/BUSL-1.1.html) (BUSL),
  [Elastic License 2.0](https://spdx.org/licenses/Elastic-2.0.html) (Elastic-2.0),
  [Redis Source Available License 2.0](https://redis.io/legal/rsalv2-agreement/) (RSALv2),
  [Confluent Community License](https://www.confluent.io/confluent-community-license/),
  [Commons Clause](https://commonsclause.com/) additions on otherwise-OSI licenses,
  "fair source" and "functional source" licenses.
- Non-commercial / no-derivatives / evaluation-only licenses.
- Proprietary EULAs, including "free for personal use" terms.
- Components without a declared license.

### Licenses for creative works

[Creative Commons (CC)](https://creativecommons.org/cc-licenses/) licenses are designed for creative works (fonts,
icons, images, documentation, texts), not software. They combine four building-block conditions:

- **BY (Attribution)**, attribution must be preserved.
- **SA (ShareAlike)**, derivative works must be released under the same license (copyleft-like effect).
- **ND (NoDerivatives)**, only unchanged redistribution is permitted.
- **NC (NonCommercial)**, no commercial use.

CC licenses **without** NC or ND (e.g. CC-BY-4.0, CC0-1.0) are acceptable for documentation and non-code assets. CC
licenses **with** NC or ND are strictly prohibited. Using any CC-licensed asset in software requires an explicit check
for a limitation similar to copyleft.

### Dual licensing

Some components are offered under dual licenses (for example, Apache OR GPL). In this case we may choose the license
that best fits our use case and record the choice in the ADR accompanying the technology decision.

### License changes

Upstream projects occasionally re-license from low- or medium-risk terms to terms that would prevent usage in the project.

If a component used in the project is affected:

1. Check whether the version already consumed was released under the old license, those artifacts remain under those terms.
1. Check whether a community fork under an OSI license has been established (see the list below).
1. If neither, migrate away from the component.
1. Record the change and the resulting decision in an Architecture Decision Record (ADR).

Recent relicensing events are listed in the table below. When considering the following ecosystems, prefer the community
forks or track upstream license status carefully:

| Project | Original license | Current upstream | Recommended fork |
| --- | --- | --- | --- |
| Terraform | MPL-2.0 | BUSL-1.1 (HashiCorp / IBM) | [OpenTofu](https://opentofu.org/) _(Linux Foundation, MPL-2.0)_ |
| Vault | MPL-2.0 | BUSL-1.1 (HashiCorp / IBM) | [OpenBao](https://openbao.org/) _(OpenSSF, MPL-2.0)_ |
| Redis | BSD-3-Clause | SSPL / RSALv2 (from 7.4) | [Valkey](https://valkey.io/) _(Linux Foundation, BSD-3-Clause)_ |
| Elasticsearch / Kibana | Apache-2.0 → SSPL / ELv2 (2021) | SSPL / ELv2 / **AGPL-3.0 re-added Aug 2024** | [OpenSearch](https://opensearch.org/) _(Linux Foundation, Apache-2.0)_ if AGPL is not viable |

The list is not exhaustive; the team should monitor the license status of any adopted technology and its transitive
dependencies.

## Tooling

A number of existing tools are available to help with the evaluation and ongoing governance of Open Source technologies.
This section provides practical guidance and examples for using these tools to assess the criteria defined
above.

| Purpose | Tool |
| --- | --- |
| Security posture | [OpenSSF Scorecard](https://scorecard.dev/) |
| Best-practice self-certification | [OpenSSF Best Practices Badge](https://www.bestpractices.dev/) |
| Dependency graph / metadata | [deps.dev](https://deps.dev/) |
| SBOM generation | [SPDX](https://spdx.dev/) toolchain, [Syft](https://github.com/anchore/syft) |
| Vulnerability data | [OSV](https://osv.dev/), [GitHub Advisory Database](https://github.com/advisories), [NVD](https://nvd.nist.gov/) |
| Vulnerability scanning | [OSV-Scanner](https://github.com/google/osv-scanner), [Grype](https://github.com/anchore/grype) |
| License & compliance scanning | [Grant](https://github.com/anchore/grant) |
| Supply-chain risk scoring | [Socket](https://socket.dev/) |

### Dependency graph and metadata

[deps.dev](https://deps.dev/) is a web-based tool that can be used to inspect the dependency graph of a package and its
transitive dependencies. It provides common information about a package (project metadata, license, version history) and
a detailed view of the package's dependency graph.

### License & compliance scanning

[Grant](https://github.com/anchore/grant) is a CLI tool for license investigation and policy enforcement. It can be used
to scan a project's dependencies for license compliance, helping to ensure that all dependencies meet the project's
licensing requirements. The tool can check licenses in container images, a Software Bill of Materials (SBOM), and local
package metadata (e.g. lockfiles) in filesystems.

The license information provided by the tool helps to assess the `FOSS-EVAL-LICENSE-*` criteria.

### Supply-chain risk scoring

Supply-chain risk scoring answers one question: can you trust a component, and everything it pulls in, enough to run
it? Score both the candidate itself and its transitive dependencies. This helps to assess the criteria
`FOSS-EVAL-SUPPLY-CHAIN-02` (transitive dependencies pass the same scrutiny) and `FOSS-EVAL-SUPPLY-CHAIN-04` (no
obfuscated code or unexplained install scripts). The following tools below provide a starting point for this assessment.

#### Known vulnerabilities across the dependency tree

[OSV-Scanner](https://github.com/google/osv-scanner) is a vulnerability scanner that can be used to find existing
vulnerabilities affecting a project's dependencies. OSV-Scanner supports generating a Software Bill of Materials (SBOM)
for lockfiles from common package managers, containers, and OS packages on Linux systems, and checks every (transitive)
dependency in the SBOM against the [OSV](https://osv.dev/) database.

Alternatively, [Syft](https://github.com/anchore/syft) can be used to generate a Software Bill of Materials (SBOM) which
can then be checked with the [Grype](https://github.com/anchore/grype) vulnerability scanner.

The information provided by these tools helps to assess the `FOSS-EVAL-SECURITY-*` criteria.

#### Repository security posture

The [OpenSSF Scorecard](https://github.com/ossf/scorecard) is an automated tool that can be used to assess a number of
important [checks](https://github.com/ossf/scorecard#checks-1) associated with software security.

The tool is available as a CLI and can be used to run checks against any public repository locally on a developer machine.
The [OpenSSF Scorecard viewer](https://scorecard.dev/viewer/) provides a hosted view of the Scorecard checks and can be
used instead of the CLI.

#### Package behavior

The [Socket](https://socket.dev/) CLI can be used to inspect what a package does at install and runtime (install scripts,
network and filesystem access, obfuscated code, telemetry, permission creep). The results of this tool help to assess the
criteria `FOSS-EVAL-SUPPLY-CHAIN-04`.

## Resources

### Foundational guidance

- [Concise Guide for Evaluating Open Source Software](https://best.openssf.org/Concise-Guide-for-Evaluating-Open-Source-Software) — OpenSSF Best Practices Working Group
- [OpenSSF Scorecard](https://github.com/ossf/scorecard) · [Scorecard Web Viewer](https://scorecard.dev/viewer/?uri=)
- [OpenSSF Baseline (OSPS Baseline)](https://baseline.openssf.org/) — minimum security baseline aligned with CRA and NIST SSDF
- [CHAOSS metrics catalogue](https://chaoss.community/kbtopic/all-metrics/)
- [Linux Foundation / TODO Group — Using Open Source Code](https://todogroup.org/resources/guides/using-open-source-code/)
- [CNCF Graduation Criteria](https://github.com/cncf/toc/blob/main/process/graduation_criteria.md) — a practical maturity model
- [SLSA v1.2](https://slsa.dev/) — Supply-chain Levels for Software Artifacts

### Licenses

- [OSI-approved licenses](https://opensource.org/licenses)
- [FSF Various Licenses and Comments about Them](https://www.gnu.org/licenses/license-list.html)
- [Blue Oak Council permissive license list](https://blueoakcouncil.org/list)
- [SPDX License List](https://spdx.org/licenses/)
- [REUSE Specification](https://reuse.software/)
- [Google's AGPL policy](https://opensource.google/documentation/reference/using/agpl-policy) — representative rationale for AGPL restrictions

### Standards

- [OpenChain (ISO/IEC 5230)](https://www.openchainproject.org/) — OSS license-compliance programs
- [OpenChain Security Assurance (ISO/IEC 18974)](https://www.openchainproject.org/) — OSS security-assurance programs
- [CycloneDX (ECMA-424)](https://cyclonedx.org/) — SBOM and adjacent BOMs
- [SPDX (ISO/IEC 5962)](https://spdx.dev/) — software package data exchange
- [EN 301 549](https://www.etsi.org/deliver/etsi_en/301500_301599/301549/) — accessibility for ICT products and services in the EU

### Industry benchmarks

- [Sonatype State of the Software Supply Chain](https://www.sonatype.com/state-of-the-software-supply-chain) — annual malicious-package and dependency trends
- [Black Duck Open Source Security & Risk Analysis (OSSRA)](https://www.blackduck.com/resources/analyst-reports/open-source-security-risk-analysis.html) — annual audit-based data on OSS in commercial codebases

### Corporate reference practices

- [Google Open Source Documentation](https://opensource.google/documentation/reference) — including [third-party review](https://opensource.google/documentation/reference/thirdparty)
