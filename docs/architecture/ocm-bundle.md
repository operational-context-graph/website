# OCM Bundle

This document defines how the Operational Context Graph (OCG) is packaged using the [Open Component Model (OCM)](https://github.com/open-component-model/open-component-model). It covers the component model, build process, release flow, and transport design for two deployment environments: connected (OCI registry) and air-gapped.

The OCG bundle contains one Helm chart, the container images of four OCG services, and two metadata files. The services are Data Ingestion, Telemetry Store, Inventory Store, and Inventory Connector. The Schema Registry is not part of the bundle yet. Third-party software that OCG needs at runtime is not part of the bundle yet either. See [Runtime dependencies and distributions](#runtime-dependencies-and-distributions). CI pins OCM CLI v0.26.0, the OCM v2 CLI.

In this document, a _service_ is one of the OCG parts with its own container image, and a _component_ is always an OCM component.

## Design overview

```mermaid
flowchart TB
    subgraph PUSH["Every push to main"]
        direction LR
        IMG["Service images<br/>(GHCR, dev tag)"] -->|skopeo copy| TAR["OCI tars and<br/>chart package"]
        TAR -->|"add, sign,<br/>verify"| DEVCTF["Dev CTF<br/>bin/ctf"]
        DEVCTF -->|transfer| DEVREG[("GHCR<br/>dev version")]
    end

    subgraph REL["System release tag vX.Y.Z"]
        direction LR
        DEVLOCAL["Dev CTF of<br/>tagged commit"] -->|"verify, extract, rebuild,<br/>sign, verify"| RELCTF["Release CTF<br/>bin/ctf"]
        RELCTF -->|transfer| RELREG[("GHCR<br/>release version")]
        RELCTF -->|tar| RELFILE["ocg-#lt;version#gt;.ctf.tgz<br/>(GitHub Release)"]
    end

    PUSH -.->|"same commit,<br/>transfer from GHCR"| REL
```

The CTF (Common Transport Format) archive is the unit of everything. CI signs it, pushes it to a registry, and ships it across the air gap. There is no second artifact format.

CI builds and signs a dev bundle from the service images on every push to `main`. A release does not rebuild anything. It takes the dev bundle of the tagged commit, verifies its signature, rebuilds the CTF at the release version from the same content, signs it again, and verifies it.

The two transport routes carry the same signed CTF:

- **Route A** pushes it to an OCI registry with `ocm transfer component-version`. CI does this for GitHub Container Registry (GHCR).
- **Route B** uses the archive `bin/ocg-<version>.ctf.tgz`, which CI attaches to the GitHub Release. An operator moves it offline and imports it into a registry inside the air gap with the same command.

The transfer copies every embedded resource into the target registry without changing the signed part of the descriptor, so the signature stays valid. Consumers verify the bundle in the registry and deploy the chart from there, with every image pinned by digest.

## Component model

### Constructor and descriptor

Two artifacts exist:

- The **component constructor** (`.ocm/component-constructor.yaml`) is hand-authored. It declares what to package and where the build put the files. It is committed to the repository.
- The **component descriptor** is generated from the constructor by `ocm add component-version` and stored inside the CTF. It records resolved values and content-addressed blob references. The signature covers this generated descriptor, not the constructor.

### Identity

| Element         | Value                                                            | Rationale                                                                                       |
| --------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Component name  | `github.com/operational-context-graph/operational-context-graph` | A namespace the project controls. Component identity is permanent once versions are published.  |
| Provider        | `operational-context-graph`                                      | The organization that produces and signs the bundle.                                            |
| Chart resource  | `chart`, type `helmChart`                                        | The umbrella OCG Helm chart, which contains the chart of every service. See [Helm chart](#helm-chart). |
| Image resources | One per service, type `ociImage`                                 | Named after the service: `data-ingestion`, `telemetry-store`, `inventory-store`, `inventory-connector`. |
| Bundle manifest | `bundle-manifest`, type `blob`                                   | Version, source commit, and image digests. See [Bundle manifest](#bundle-manifest).             |
| Image values    | `image-values`, type `blob`                                      | Helm values that pin every image by digest. See [Image values](#image-values).                  |

The bundle contains seven resources: four images, the chart, the bundle manifest, and the image values.

### Constructor

The constructor has one image entry per service. Image entries differ only in `name` and `input.path`. Adding a service is one entry here, one image build, and one entry in the service list of the build scripts.

```yaml
components:
  - name: github.com/operational-context-graph/operational-context-graph
    version: ${VERSION}
    provider:
      name: operational-context-graph
    resources:
      - name: data-ingestion
        type: ociImage
        version: ${VERSION}
        input:
          type: File/v1
          mediaType: application/vnd.ocm.software.oci.layout.v1+tar
          path: ./bin/images/data-ingestion.oci.tar
      # …one entry each for telemetry-store, inventory-store, inventory-connector
      - name: chart
        type: helmChart
        version: ${VERSION}
        input:
          type: Helm/v1
          path: ./bin/operational-context-graph-${VERSION}.tgz
      - name: bundle-manifest
        type: blob
        version: ${VERSION}
        input:
          type: File/v1
          mediaType: application/yaml
          path: ./bin/bundle-manifest.yaml
      - name: image-values
        type: blob
        version: ${VERSION}
        input:
          type: File/v1
          mediaType: application/yaml
          path: ./bin/image-values.yaml
```

A few decisions are encoded here:

- `${VERSION}` is expanded from an environment variable at build time, not hardcoded. The constructor cannot disagree with the build invocation.
- Every resource is embedded by value. `Helm/v1` stores the packaged chart, and `File/v1` with the OCI layout media type stores each image. Each appears in the generated descriptor as a `LocalBlob/v1` reference, which makes the CTF self-contained.
- Each image tar is an OCI image layout with `oci-layout` and `index.json` at its root, and exactly one entry in `index.json`. The preflight rejects any other layout.
- The media type `application/vnd.ocm.software.oci.layout.v1+tar` tells OCM to unpack the tar into a native OCI artifact. Without it, OCM stores the tar as an opaque `application/x-tar` blob that no registry or runtime can pull. `ocm verify` accepts such a bundle, so the build checks the stored form. See [Build stages](#build-stages).
- `ociImage` is a resource type, not an input type. The OCM v2 CLI documents only `File/v1`, `Dir/v1`, `Helm/v1`, `UTF8/v1`, `Wget/v1`, `S3/v2`, and `Git/v1` as input types.
- Paths are relative to the repository root. Packaging runs from the root with `--working-directory .`.
- The images are single-platform `linux/amd64`. Multi-platform images, with `linux/arm64` in the same image index, are not built yet.

### Descriptor

The generated descriptor records the type, version, access, and digest of every resource. The access of every resource is a `LocalBlob/v1` reference with a `localReference` of the form `sha256:<digest>`. The signature is named `ocg-sig`.

The access stays `LocalBlob/v1` when the bundle is transferred into a registry. OCM stores the chart and each image as regular OCI artifacts in the component's repository, at `<registry>/<path>/component-descriptors/<component name>@<digest>`. They are digest-only entries. No standalone repository such as `<registry>/data-ingestion` exists, and the registry lists only the component repository. Look for an image with `ocm download resource`, not with a registry package list. For GHCR, the path is `ghcr.io/<owner>/ocm`. OCM tooling fetches every resource from this digest-pinned location in whichever registry holds the bundle. Image locations never need rewriting when the bundle moves between registries.

The signature covers `digest.value`, but not `access.localReference`, which is where OCM fetches the content from. Both must be equal. A consumer checks this before it deploys. The separate deployment page describes the steps.

### Bundle manifest

The `bundle-manifest` resource is a plain YAML summary of the bundle that deployment tooling can read without parsing the OCM descriptor. It carries the bundle version, the source commit, and the digest of every service image.

```yaml
version: "1.2.3"
sourceCommit: "<git commit>"
imageDigests:
  data-ingestion: "sha256:<image digest>"
  # …one entry per service
```

The build generates the manifest from the image tarballs, and the inspect stage checks its digests against the tarballs again, so the two cannot drift. The descriptor remains authoritative. The signature covers the manifest like any other resource.

### Versioning

Two kinds of bundle versions exist:

| Kind    | Version                       | Created by                                            |
| ------- | ----------------------------- | ----------------------------------------------------- |
| Dev     | `0.0.0-dev.<date>-<short sha>` | CI, on every push to `main`                           |
| Release | `X.Y.Z`                       | The release workflow, from the git tag `vX.Y.Z`       |

The dev version uses the commit date as `YYYYMMDD` and the first seven characters of the commit SHA. The service images carry the same version as their tag. CI passes `dev.<date>-<short sha>`, and the build script prefixes it with `0.0.0-` because OCM and Helm both require strict semantic versioning (semver).

A release bundle never shows a dev version. The component version, every resource version, the `version` in the bundle manifest, and the `version` and `appVersion` of the chart are all the release version. The images, image values, and the rest of the chart and manifest are identical to the dev bundle. The image digests prove this.

The release workflow enforces that a release version maps to an exact, clean tag, using `make ocm-release-preflight`:

- The working tree must be clean.
- The current commit must carry the tag `v<VERSION>`.

The dev build does not apply these checks, because dev builds run on untagged commits. `ocm transfer` overwrites an existing version without warning, so the publish script first checks that the version does not exist in the target. Target registries SHOULD also enforce tag immutability.

### Image values

The `image-values` resource is a Helm values file that pins every image of the bundle by digest. The build generates it from the same image digests as the descriptor. After the transfer, the charts must point at the images in the target registry, and writing the digests by hand is error-prone. Because the file is signed with the bundle, the digests in it are exactly the ones the signature covers.

```yaml
data-ingestion:
  image:
    repository: ${IMAGE_REPOSITORY}
    digest: "sha256:<image digest>"
# …one block per service
```

The keys are the ones the umbrella chart reads, so Helm applies them without a mapping step. The inspect stage fails the build if a service chart lacks `image.repository` or `image.digest`. Helm ignores unknown keys silently, and the install would then fall back to the mutable tag.

The digests are known at build time. The repository is not, because it depends on the registry the bundle is transferred into. The file therefore uses the placeholder `${IMAGE_REPOSITORY}`, which deployment replaces with the bundle's location in the registry. The build fails if the placeholder is missing from the generated file.

## Helm chart

One umbrella chart in `helm/` deploys OCG. It declares every part as a dependency with a local `file://charts/<name>` path and an `<name>.enabled` condition. The bundle carries this one chart resource, and the packaged chart contains all subcharts.

The subcharts are:

- The four service charts: `data-ingestion`, `telemetry-store`, `inventory-store`, and `inventory-connector`.
- Four wrapper charts for third-party software: `postgresql`, `doris`, `otelcol`, and `pgadmin`.

The build runs `helm dependency update helm/` and then `helm package helm/ --version <VERSION>`. The charts in the repository carry the placeholder version `0.0.1`, and the build replaces the chart version. The chart is packaged as `bin/operational-context-graph-<VERSION>.tgz`.

Every service chart exposes the same image values: repository, tag, and digest. When a digest is set, the image renders as `<repository>@<digest>`. Otherwise it renders as `<repository>:<tag>`. In the umbrella chart, these values sit under the service's key, for example `data-ingestion.image.digest`. The tag default keeps a plain `helm install` usable during development.

Every component chart also exposes a `customAnnotations` map for continuous delivery (CD) systems such as Argo CD or Flux. See the chart README in the repository for an example.

## Repository layout

OCM packaging adds the `.ocm/` folder, two scripts, and Makefile targets to the `operational-context-graph` git repository.

```text
operational-context-graph/               # the operational-context-graph git repository
├── helm/                                # umbrella OCG Helm chart
│   ├── Chart.yaml                       # placeholder version, set at build time
│   ├── values.yaml
│   ├── templates/
│   └── charts/                          # one local subchart per service and third-party wrapper
├── .ocm/
│   ├── component-constructor.yaml       # hand-authored OCM input
│   ├── config                           # OCM configuration, contains no key material
│   ├── ocg.pub.pem                      # public verification key, safe to commit
│   └── README.md
├── scripts/
│   ├── ocm-bundle.sh                    # build, package, inspect, sign, verify
│   └── ocm-reversion.sh                 # release: re-version a dev bundle
├── bin/                                 # git-ignored build output
│   ├── images/<service>.oci.tar         # one image per service
│   ├── operational-context-graph-<version>.tgz
│   ├── bundle-manifest.yaml
│   ├── image-values.yaml
│   ├── ctf/                             # the CTF archive, the shipped unit
│   └── ocg-<version>.ctf.tgz            # Route B archive
├── Makefile
└── …
```

The repository's `.gitignore` ignores `*.pem` and `*.key`, so the public key has an explicit exception. The private key is never committed.

## Build design

OCM packaging lives as a set of Makefile targets alongside the existing build, lint, and coverage targets.

| Target                       | Purpose                                                                                                    |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `make ocm-build`             | Builds and signs a bundle from image tarballs already in `bin/images/`. `VERSION` is required.             |
| `make ocm-release-preflight` | Checks that `HEAD` carries the tag `v<VERSION>` and that the working tree is clean.                        |
| `make ocm-dev-images`        | Builds all service images locally with `docker buildx bake` and exports them as OCI layout tarballs.       |
| `make ocm-dev`               | Runs `ocm-dev-images`, then `ocm-build` with a dev version. For local testing only.                        |
| `make ocm-test`              | Tests the OCM scripts with synthetic images and a local registry. Needs no Docker, GHCR access, or secrets. |

Local builds are for testing. CI is the only path that publishes to the registry.

The `OCM Bundle Tests` workflow runs `make ocm-test` on every pull request that changes OCM files. It also runs on a bump of the OCM CLI version. See [Testing](#testing).

The design rests on these invariants:

- The bundle script produces a signed and verified CTF, unless `SKIP_SIGN=1` is set explicitly for an unsigned test bundle.
- Cheap checks run before building: a valid semver `VERSION`, the presence of the private key and the public key, and exactly one entry in each image tarball's `index.json`.
- The CTF is deleted before each packaging run. The CLI's default conflict policy aborts on an existing version, and nothing from a previous run may carry over.
- One configuration file, `.ocm/config`, defines the signature `ocg-sig` and the RSA signing algorithm. It holds no key material. Every script passes it explicitly with `--config`, because implicit discovery depends on the working directory.

### Build stages

`scripts/ocm-bundle.sh` runs these stages:

1. **Preflight**: the checks above.
2. **Build**: `helm dependency update` and `helm package` produce the chart. The script generates the bundle manifest and the image values from the digests in the image tarballs.
3. **Package**: one `ocm add component-version` invocation reads the constructor, collects all resources, and writes the CTF to `bin/ctf`.
4. **Inspect**: checks compare the digests in the bundle manifest with the image tarballs, and the keys in the image values with the service charts. `scripts/ocm-check-bundle.sh` then reads the CTF. Every resource must exist, and every image must be an OCI artifact with an OCI manifest or index media type and the `ociArtifactDigest/v1` digest.
5. **Sign**: `ocm sign component-version --signature ocg-sig`. One signature covers all resources.
6. **Verify**: `ocm verify component-version --signature ocg-sig`.

At the end, the script archives `bin/ctf` as `bin/ocg-<version>.ctf.tgz`. The archive holds the directory `ctf/` at its root. For Route B, extract the archive and transfer from the extracted `ctf` directory.

### Release re-versioning

`scripts/ocm-reversion.sh <dev-version> <release-version> <source-registry>` turns a dev bundle into a release bundle. It runs these stages:

1. **Fetch**: transfers the dev component version from `<registry>/ocm` into a local CTF.
2. **Verify source**: verifies the signature of the dev bundle, then pins the reference to the signed descriptor digest. Every later read and download goes through this pinned reference. The signature does not cover `access.localReference`, so an unpinned download could be redirected to other content.
3. **Extract**: reads the resource versions from the dev descriptor and downloads every resource.
4. **Build**: generates a new constructor at the release version and builds a new CTF from the extracted resources. Component labels come from the committed constructor, because the signature does not cover labels. The script refuses to unpack a chart archive that contains links or paths outside its folder.
5. **Sign** and **Verify**: signs the new CTF with `ocg-sig` and verifies it.

The script sets every version field to the release version. It repackages the chart with `helm package --version` and `--app-version`, and it rewrites the `version` in the bundle manifest. It re-adds the downloaded resources with documented input types: `Dir/v1` with the OCI layout media type for each image, `Helm/v1` for the chart, and `File/v1` for the two blobs. `scripts/ocm-check-bundle.sh` then checks that no dev version remains and that the content matches the dev bundle. Image and image-values digests must be equal. The bundle manifest and the chart must be equal apart from their version fields. A difference fails the build before signing.

## CI publishing

| Event                          | Workflow                    | Result                                                                                                                                                   |
| ------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Push to `main`                 | `ci.yml`                    | Pulls the service images as OCI layout tarballs with `skopeo`, runs `make ocm-build`, and publishes the dev bundle to `ghcr.io/<owner>/ocm`.            |
| System release tag `vX.Y.Z`    | `release-system.yml`        | Runs `make ocm-release-preflight`, then `scripts/ocm-reversion.sh`, publishes the release bundle, and attaches `ocg-<version>.ctf.tgz` to the GitHub Release. |
| Weekly schedule                | `artifact-cleanup.yml`      | Deletes dev bundle versions older than seven days from GHCR.                                                                                             |

The workflows install the OCM CLI with `scripts/install-ocm.sh`, which downloads a pinned version and checks its SHA-256 checksum. The release workflow derives the dev version from the commit date and SHA of the release tag. The dev bundle of that commit must still exist, and the weekly cleanup deletes dev versions older than seven days.

Both workflows publish with `scripts/ocm-publish.sh <version> <target-repository>`. The script runs five stages:

1. **Verify source**: verifies the signature of the local CTF.
2. **Check absent**: fails if the component version already exists in the target with a different descriptor. A version that exists with exactly the signed descriptor skips the transfer and runs the verify stages. Any lookup error other than "component version not found" also fails the publish.
3. **Transfer**: copies the CTF to the target repository.
4. **Verify target**: verifies the signature of the copy in the target. The reference is pinned to the signed digest of the source descriptor.
5. **Verify content**: downloads every resource from the target and discards it. `ocm verify` checks only the descriptor signature and passes when blobs are missing, so only a download proves that the push is complete.

A re-run that builds the bundle again gets a new signed descriptor, because the creation time is signed. The script then refuses to overwrite the existing version. To recover, delete that version in the registry and re-run the publish job. The script skips the transfer only when the local CTF has exactly the descriptor that is already in the registry. The script publishes only to `ghcr.io` targets.

## Testing

`make ocm-test` tests the OCM scripts end to end in about 40 seconds. It needs no Docker, no GHCR access, and no secrets.

The test writes synthetic OCI image layouts and a throwaway signing key. It starts an in-memory registry on `127.0.0.1`. It then runs the real scripts in a temporary copy of the repository files.

- **Happy path:** builds and signs a dev bundle, publishes it, re-versions it to a release, and publishes the release. It checks the resources, the image types, and the versions. Helm must render every service image by digest from the published `image-values`.
- **Gates that must fail:** each gate in this document gets a case that breaks its input. Examples are a bad version, a missing OCI layout media type, a leftover dev version, a release that differs from its dev bundle, a dev bundle with a bad signature, an unsafe archive, a tampered descriptor, an existing version with a different descriptor, and a blob missing from the registry. The test also deletes a partial version and publishes it again.
- **Consistency:** `ci.yml`, `release-system.yml`, and the test workflow pin the same OCM CLI version and checksum. Every job pins the same Helm version.

The `OCM Bundle Tests` workflow runs the test on pull requests that change OCM files, including a bump of the OCM CLI pin. The test registry does not model GHCR authentication or package permissions. The first real publish checks those.

## Runtime dependencies and distributions

OCG needs software it does not build itself, for example a relational database, a time-series database, and an OpenTelemetry collector. The umbrella chart deploys PostgreSQL, Doris, and the collector through wrapper charts.

Only the wrapper charts are in the bundle. The third-party images are not. Their values reference upstream registries by digest, and the bundle does not embed them. An air-gapped environment must mirror these images itself until dependency bundles exist.

The Kubernetes operators for PostgreSQL and Doris are cluster-level software with their own release cadence. The OCM bundle does not include them. Install them once per cluster before the application chart, because a single `helm install` cannot guarantee that CRDs exist first. The chart README lists the steps.

### Planned: dependency bundles and distributions

The design below is not implemented yet. It follows the Autonomous Operations Satellite bundle, where each product and its runtime dependencies ship as separate bundles that a distribution combines.

| Bundle                 | Contents                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| OCG bundle             | The OCG chart, the OCG images, the bundle manifest, and the image values.                   |
| Dependency bundles     | Chart, images, bundle manifest, and image values of third-party software OCG needs.         |
| Framework distribution | References to the OCG bundle and every dependency bundle, at the versions tested together.  |
| Custom distributions   | A reference to the framework distribution, plus a consumer's extensions.                    |

A **distribution** is a bundle that can be installed on its own. Dependency images would be fetched from upstream release channels in CI by pinned digest, verified, and embedded like OCG's own images. A custom distribution adds what its environment needs, such as values, and the referenced bundles keep their own signatures. Air-gap transport would carry a distribution and every bundle it references in one CTF by transferring recursively. `.ocm/config` already sets recursive transfer.

The OCG services stay in one OCM component. They are built from one repository and released together, so splitting them would add versions to coordinate without adding flexibility. Revisit this if services start to release independently.

## Signing and verification

### Trust model

Plain RSA signatures with a pinned public key. The team generates an RSA key pair once. Signatures use RSASSA-PSS with plain encoding. The signature is stored in the descriptor, and verification requires the public key from the OCM configuration.

- The **private key** is never committed. Only the signing step of the build can read it.
- The **public key** is committed at `.ocm/ocg.pub.pem` and distributed to every environment where verification happens, including every consumer that verifies the bundle before deployment.

The same key signs dev bundles and release bundles. The release workflow verifies the dev signature with the public key before it trusts the dev content.

**Key rotation** requires generating a new RSA key pair, replacing the private key in the signing environment, committing the new public key, and distributing it to every verification environment through the same trusted channel used for initial provisioning. For air-gapped environments this means a coordinated update.

### What the signature covers

Signing hashes a normalized form of the descriptor, which records every resource's digest. One signature covers the chart, all images, the bundle manifest, and the image values. Replacing any one of them is detected, as long as deployment checks the resource locations and uses the signed digests. The normalization leaves out each resource's `access`. This is why a transfer keeps the signature valid, and why deployment checks `localReference` separately.

### Verification points

1. In CI, immediately after signing, in the bundle script and in the re-versioning script.
2. In the release workflow, on the dev bundle before extraction.
3. Against the registry copy, in the publish script right after the transfer. A download of every resource follows, because signature verification does not read the blobs.
4. Before deployment, by the consumer with OCM tooling.
