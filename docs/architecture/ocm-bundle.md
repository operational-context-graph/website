# OCM Bundle

This document defines how the Operational Context Graph (OCG) is packaged using the [Open Component Model (OCM)](https://github.com/open-component-model/open-component-model). It covers the component model, build process, release flow, and transport design for two deployment environments: connected (OCI registry) and air-gapped.

The OCG bundle contains one Helm chart, the container images of four OCG services, and two metadata files. The services are Data Ingestion, Telemetry Store, Inventory Store, and Inventory Connector. The Schema Registry is not part of the bundle yet. Third-party software that OCG needs at runtime is not part of the bundle yet either. See [Runtime dependencies and distributions](#runtime-dependencies-and-distributions).

In this document, a _service_ is one of the OCG parts with its own container image, and a _component_ is always an OCM component.

## Design overview

```mermaid
flowchart TB
    subgraph PUSH["Every push to main"]
        direction LR
        IMG["Service images<br/>(dev tag)"] --> BUILD["Package, sign,<br/>and verify"]
        BUILD --> DEVCTF["Dev bundle"]
        DEVCTF -->|publish| DEVREG[("Registry<br/>dev version")]
    end

    subgraph REL["System release tag vX.Y.Z"]
        direction LR
        DEVIN["Dev bundle of<br/>the tagged commit"] -->|"verify, re-version,<br/>sign, verify"| RELCTF["Release bundle"]
        RELCTF -->|publish| RELREG[("Registry<br/>release version")]
        RELCTF -->|archive| RELFILE["ocg-#lt;version#gt;.ctf.tgz<br/>(GitHub Release)"]
    end

    PUSH -.->|"same commit"| REL
```

The CTF (Common Transport Format) archive is the unit of everything. CI signs it, pushes it to a registry, and ships it across the air gap. There is no second artifact format.

CI builds and signs a dev bundle from the service images on every push to `main`. A release does not rebuild anything. It takes the dev bundle of the tagged commit, verifies its signature, rebuilds the CTF at the release version from the same content, and signs it again.

The two transport routes carry the same signed CTF:

- **Route A** pushes it to an OCI registry. CI does this for GitHub Container Registry (GHCR).
- **Route B** uses the archive `ocg-<version>.ctf.tgz`, which CI attaches to the GitHub Release. An operator moves it offline and imports it into a registry inside the air gap.

The transfer copies every embedded resource into the target registry without changing the signed part of the descriptor, so the signature stays valid. Consumers verify the bundle in the registry and deploy the chart from there, with every image pinned by digest.

## Component model

### Constructor and descriptor

Two artifacts exist:

- The **component constructor** (`.ocm/component-constructor.yaml`) is hand-authored. It declares what to package and where the build put the files. It is committed to the repository.
- The **component descriptor** is generated from the constructor and stored inside the CTF. It records resolved values and content-addressed blob references. The signature covers this generated descriptor, not the constructor.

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

The constructor has one image entry per service. It is the only list of services, and the build reads it. Adding a service to the bundle is one entry here. The service also needs an image build target and a Helm subchart that carry the same name.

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

- `${VERSION}` comes from the build invocation, not from the file. The constructor cannot disagree with the build.
- Every resource is embedded by value, so the CTF is self-contained. Each appears in the descriptor as a `LocalBlob/v1` reference.
- The media type `application/vnd.ocm.software.oci.layout.v1+tar` tells OCM to unpack each image tar into a native OCI artifact. Without it, OCM stores an opaque tar blob that no registry or runtime can pull. `ocm verify` accepts such a bundle, so the build checks the stored form.
- The images are single-platform `linux/amd64`. Multi-platform images are not built yet.

### Descriptor

The generated descriptor records the type, version, access, and digest of every resource. The signature is named `ocg-sig`.

The access stays `LocalBlob/v1` when the bundle is transferred into a registry. OCM stores the chart and each image as regular OCI artifacts in the component's repository, at `<registry>/<path>/component-descriptors/<component name>@<digest>`. They are digest-only entries. No standalone repository such as `<registry>/data-ingestion` exists, and the registry lists only the component repository. For GHCR, the path is `ghcr.io/<owner>/ocm`. OCM tooling fetches every resource from this digest-pinned location, so image locations never need rewriting when the bundle moves between registries.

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

The build generates the manifest from the image digests, so it cannot drift from the images. The descriptor remains authoritative. The signature covers the manifest like any other resource.

### Versioning

Two kinds of bundle versions exist:

| Kind    | Version                       | Created by                                            |
| ------- | ----------------------------- | ----------------------------------------------------- |
| Dev     | `0.0.0-dev.<date>-<short sha>` | CI, on every push to `main`                           |
| Release | `X.Y.Z`                       | The release workflow, from the git tag `vX.Y.Z`       |

The dev version uses the commit date as `YYYYMMDD` and the first seven characters of the commit SHA. The service images carry the same version as their tag. The `0.0.0-` prefix keeps the version valid semantic versioning (semver), which OCM and Helm both require.

A release bundle never shows a dev version. The component version, every resource version, the `version` in the bundle manifest, and the `version` and `appVersion` of the chart are all the release version. The images, image values, and the rest of the chart and manifest are identical to the dev bundle. The image digests prove this.

A release version maps to an exact, clean tag. The working tree must be clean, and the current commit must carry the tag `v<VERSION>`. Dev builds skip these checks, because they run on untagged commits. A published version is never overwritten. Target registries SHOULD also enforce tag immutability.

### Image values

The `image-values` resource is a Helm values file that pins every image of the bundle by digest. The build generates it from the same image digests as the descriptor. Because the file is signed with the bundle, the digests in it are exactly the ones the signature covers.

```yaml
data-ingestion:
  image:
    repository: ${IMAGE_REPOSITORY}
    digest: "sha256:<image digest>"
# …one block per service
```

The keys are the ones the umbrella chart reads, so Helm applies them without a mapping step. The build fails if a service chart does not read them. Helm ignores unknown keys silently, and the install would then fall back to the mutable tag.

The digests are known at build time. The repository is not, because it depends on the registry the bundle is transferred into. The file therefore uses the placeholder `${IMAGE_REPOSITORY}`, which deployment replaces with the bundle's location in the registry.

## Helm chart

One umbrella chart in `helm/` deploys OCG. It declares every part as a local subchart dependency with an `<name>.enabled` condition. The bundle carries this one chart resource, and the packaged chart contains all subcharts.

The subcharts are:

- The four service charts: `data-ingestion`, `telemetry-store`, `inventory-store`, and `inventory-connector`.
- Four wrapper charts for third-party software: `postgresql`, `doris`, `otelcol`, and `pgadmin`.

The charts in the repository carry the placeholder version `0.0.1`, and the build sets the real version.

Every service chart exposes the same image values: repository, tag, and digest. When a digest is set, the image renders as `<repository>@<digest>`. Otherwise it renders as `<repository>:<tag>`. In the umbrella chart, these values sit under the service's key, for example `data-ingestion.image.digest`. The tag default keeps a plain `helm install` usable during development.

Every component chart also exposes a `customAnnotations` map for continuous delivery (CD) systems such as Argo CD or Flux. See the chart README in the repository for an example.

## Repository layout

OCM packaging adds the `.ocm/` folder, a few scripts, and Makefile targets to the `operational-context-graph` git repository.

```text
operational-context-graph/
├── helm/                                # umbrella OCG Helm chart and one subchart per part
├── .ocm/
│   ├── component-constructor.yaml       # hand-authored OCM input
│   ├── config                           # OCM configuration, contains no key material
│   └── ocg.pub.pem                      # public verification key, safe to commit
├── scripts/ocm-*.sh                     # build, re-versioning, publishing, and checks
├── bin/                                 # git-ignored build output, including the CTF
└── Makefile
```

The private key is never committed.

## Build design

The build runs as one script, started by Makefile targets. `make ocm-dev` builds a bundle locally for testing. CI is the only path that publishes to the registry. A separate test, `make ocm-test`, runs the scripts against synthetic images and a local registry. See [Testing](#testing).

The design rests on these invariants:

- The build produces a signed and verified CTF. An unsigned bundle exists only for explicit local tests.
- Cheap checks run before building: a valid semver version, the presence of the signing keys, and the layout of every image tarball.
- Nothing from a previous run carries over. The build starts from an empty CTF.
- One configuration file, `.ocm/config`, defines the signature `ocg-sig` and the RSA signing algorithm. It holds no key material.

### Build stages

1. **Preflight**: the checks above.
2. **Build**: package the chart, then generate the bundle manifest and the image values from the image digests.
3. **Package**: one `ocm add component-version` run reads the constructor, collects all resources, and writes the CTF.
4. **Inspect**: check that the digests agree across the manifest, the image values, and the image tarballs. Check that the image values match the keys the charts read. Read the CTF and require every resource, with every image stored as an OCI artifact.
5. **Sign**: one signature covers all resources.
6. **Verify**: check the signature again.

At the end, the build archives the CTF as `ocg-<version>.ctf.tgz` for Route B.

### Release re-versioning

A release turns the dev bundle of the tagged commit into a release bundle. It runs these stages:

1. **Fetch**: copy the dev component version from the registry into a local CTF.
2. **Verify source**: verify the signature of the dev bundle. Every later read goes through a reference pinned to the signed descriptor digest. The signature does not cover `access.localReference`, so an unpinned download could be redirected to other content.
3. **Extract**: download every resource of the dev bundle.
4. **Build**: build a new CTF at the release version from the extracted resources. The chart and the bundle manifest get the release version. Component labels come from the committed constructor, because the signature does not cover labels. Archives from the registry are unpacked only if they contain no links or paths outside their folder.
5. **Check**: confirm that no dev version remains. Image and image-values digests must equal the dev bundle. The manifest and the chart must equal it apart from their version fields. A difference fails the release before signing.
6. **Sign** and **verify**: sign the new CTF with `ocg-sig` and verify it.

## CI publishing

| Event                          | Result                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Push to `main`                 | Builds the dev bundle from the dev images and publishes it to `ghcr.io/<owner>/ocm`.                         |
| System release tag `vX.Y.Z`    | Re-versions the dev bundle, publishes the release bundle, and attaches `ocg-<version>.ctf.tgz` to the GitHub Release. |
| Weekly schedule                | Deletes dev bundle versions older than seven days from GHCR.                                                 |

The release finds the dev bundle by the commit date and SHA of the release tag. That dev bundle must still exist. A release follows its dev build within minutes, so the weekly cleanup does not affect it.

Both publishing jobs run the same five stages:

1. **Verify source**: verify the signature of the local CTF.
2. **Check absent**: fail if the component version already exists in the target with a different descriptor. A version that exists with exactly the signed descriptor skips the transfer and runs the verify stages. Any lookup error other than "component version not found" also fails the publish.
3. **Transfer**: copy the CTF to the target repository.
4. **Verify target**: verify the signature of the copy in the target, through a reference pinned to the signed digest.
5. **Verify content**: download every resource from the target and discard it. `ocm verify` checks only the descriptor signature and passes when blobs are missing, so only a download proves that the push is complete.

CI builds and signs the bundle in one job and publishes it in another. The build job holds the signing key but cannot write packages. The publish job writes packages but cannot read the key. The publish job verifies the signature before it transfers anything.

The build job uploads the signed CTF as an artifact. Re-running only the failed jobs publishes the same CTF, so an interrupted publish can finish without a manual step. Re-running all jobs rebuilds the bundle. The creation time is signed, so the new descriptor differs, and the publish refuses to overwrite the existing version. To recover, delete that version in the registry first.

## Testing

`make ocm-test` tests the scripts end to end in under a minute. It needs no Docker, no GHCR access, and no secrets. It uses synthetic images, a throwaway signing key, and an in-memory registry. A workflow runs it on every pull request that changes OCM files.

The test builds, publishes, re-versions, and publishes again. Helm must render every service image by digest from the published image values. Each gate in this document also has a case that breaks its input, and the gate must fail. The test registry does not model GHCR authentication or package permissions. The first real publish checks those.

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

A **distribution** is a bundle that can be installed on its own. Dependency images would be fetched from upstream release channels in CI by pinned digest, verified, and embedded like OCG's own images. A custom distribution adds what its environment needs, such as values, and the referenced bundles keep their own signatures. Air-gap transport would carry a distribution and every bundle it references in one CTF by transferring recursively.

The OCG services stay in one OCM component. They are built from one repository and released together, so splitting them would add versions to coordinate without adding flexibility. Revisit this if services start to release independently.

## Signing and verification

### Trust model

Plain RSA signatures with a pinned public key. The team generates an RSA key pair once. Signatures use RSASSA-PSS with plain encoding. The signature is stored in the descriptor, and verification requires the public key from the OCM configuration.

- The **private key** is never committed. Only the signing step of the build can read it.
- The **public key** is committed at `.ocm/ocg.pub.pem` and distributed to every environment where verification happens, including every consumer that verifies the bundle before deployment.

The same key signs dev bundles and release bundles. The release verifies the dev signature with the public key before it trusts the dev content.

**Key rotation** requires generating a new RSA key pair, replacing the private key in the signing environment, committing the new public key, and distributing it to every verification environment through the same trusted channel used for initial provisioning. For air-gapped environments this means a coordinated update.

### What the signature covers

Signing hashes a normalized form of the descriptor, which records every resource's digest. One signature covers the chart, all images, the bundle manifest, and the image values. Replacing any one of them is detected, as long as deployment checks the resource locations and uses the signed digests. The normalization leaves out each resource's `access`. This is why a transfer keeps the signature valid, and why deployment checks `localReference` separately.

### Verification points

1. In CI, immediately after signing, at build and at release.
2. At release, on the dev bundle before extraction.
3. Against the registry copy, right after the transfer. A download of every resource follows, because signature verification does not read the blobs.
4. Before deployment, by the consumer with OCM tooling.
