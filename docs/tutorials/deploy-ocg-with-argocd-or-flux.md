---
title: Deploy the Operational Context Graph with ArgoCD or Flux
---

# Deploy the Operational Context Graph with ArgoCD or Flux

By the end of this tutorial, you will have the Operational Context Graph managed by a GitOps CD system with controlled rollout ordering: infrastructure first, application services second, connectors and collectors last. The OCG Helm chart exposes a `customAnnotations` map on every component. You supply the annotation keys your CD system requires; the chart places them on every Kubernetes resource it generates.

## Prerequisites

- The Operational Context Graph deployed on Kubernetes (see [Deploy the Operational Context Graph on Kubernetes](./deploy-ocg-on-kubernetes.md))
- [`kubectl`](https://kubernetes.io/docs/tasks/tools/) configured against your target cluster
- ArgoCD or Flux installed in your cluster

## Step 1 — Create a values file

### ArgoCD

ArgoCD uses the `argocd.argoproj.io/sync-wave` annotation to control the order in which resources are applied during a sync. Lower wave numbers are applied first. Resources in the same wave are applied in parallel.

Assign waves to match OCG's dependency order:

| Wave | Components | Reason |
|------|-----------|--------|
| `"0"` | postgresql, doris | Databases must be running before services can connect |
| `"1"` | data-ingestion, inventory-store, telemetry-store | Application services depend on the databases |
| `"2"` | inventory-connector, otelcol | Connectors and collectors depend on the services |

Create a values file:

```yaml
# values-argocd.yaml
postgresql:
  customAnnotations:
    argocd.argoproj.io/sync-wave: "0"

doris:
  customAnnotations:
    argocd.argoproj.io/sync-wave: "0"

data-ingestion:
  customAnnotations:
    argocd.argoproj.io/sync-wave: "1"

inventory-store:
  customAnnotations:
    argocd.argoproj.io/sync-wave: "1"

telemetry-store:
  customAnnotations:
    argocd.argoproj.io/sync-wave: "1"

inventory-connector:
  customAnnotations:
    argocd.argoproj.io/sync-wave: "2"

otelcol:
  customAnnotations:
    argocd.argoproj.io/sync-wave: "2"
```

### Flux

Flux uses server-side apply (SSA) to reconcile resources. By default it uses the `Override` strategy, which overwrites all fields it manages. Set `kustomize.toolkit.fluxcd.io/ssa: Merge` on a component to tell Flux to merge its changes rather than override, preserving fields managed by other controllers such as a Vertical Pod Autoscaler.

Create a values file:

```yaml
# values-flux.yaml
data-ingestion:
  customAnnotations:
    kustomize.toolkit.fluxcd.io/ssa: Merge

inventory-store:
  customAnnotations:
    kustomize.toolkit.fluxcd.io/ssa: Merge

telemetry-store:
  customAnnotations:
    kustomize.toolkit.fluxcd.io/ssa: Merge
```

## Step 2 — Register OCG with your CD system

### ArgoCD

Commit your `values-argocd.yaml` to the same Git repository that ArgoCD watches for your cluster. Then create an ArgoCD `Application` manifest that references it:

```yaml
# argocd-app.yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: ocg
  namespace: argocd
spec:
  project: default
  source:
    repoURL: https://github.com/<your-org>/<your-repo>
    targetRevision: HEAD
    path: helm
    helm:
      valueFiles:
        - values-argocd.yaml
  destination:
    server: https://kubernetes.default.svc
    namespace: <your-namespace>
  syncPolicy:
    automated:
      prune: true
      selfHeal: true
```

Apply it to your cluster:

```sh
kubectl apply -f argocd-app.yaml
```

Expected: `application.argoproj.io/ocg created`.

ArgoCD syncs wave 0 first and waits for all wave-0 resources to be healthy before starting wave 1, then wave 2.

### Flux

Flux manages Helm releases through the `HelmRelease` CRD. Commit your `values-flux.yaml` to the Git repository that Flux watches for your cluster, then store it in a ConfigMap:

```sh
kubectl create configmap ocg-flux-values \
  --from-file=values-flux.yaml \
  -n <your-namespace>
```

Expected: `configmap/ocg-flux-values created`.

Create a `HelmRelease` manifest that references the OCG chart from your Git repository and the values ConfigMap:

```yaml
# flux-helmrelease.yaml
apiVersion: helm.toolkit.fluxcd.io/v2
kind: HelmRelease
metadata:
  name: ocg
  namespace: <your-namespace>
spec:
  interval: 10m
  chart:
    spec:
      chart: helm
      sourceRef:
        kind: GitRepository
        name: <your-ocg-gitrepository>
        namespace: flux-system
  valuesFrom:
    - kind: ConfigMap
      name: ocg-flux-values
```

Apply it to your cluster:

```sh
kubectl apply -f flux-helmrelease.yaml
```

Expected: `helmrelease.helm.toolkit.fluxcd.io/ocg created`.

## Step 3 — Verify the annotations

After the CD system has synced, confirm the annotations are present on the deployed resources.

The examples below assume the Helm release is named `ocg`. If you used a different release name, replace `ocg-` with `<your-release-name>-`.

### ArgoCD

Check the wave annotation on the application services:

```sh
for dep in ocg-data-ingestion ocg-inventory-store ocg-telemetry-store otelcol; do
  echo "$dep: $(kubectl get deployment $dep -n <your-namespace> \
    -o jsonpath='{.metadata.annotations.argocd\.argoproj\.io/sync-wave}')"
done
```

Expected: wave `"1"` for the three services, wave `"2"` for otelcol.

Check the wave annotation on the inventory connector:

```sh
kubectl get cronjob ocg-inventory-connector -n <your-namespace> \
  -o jsonpath='{.metadata.annotations.argocd\.argoproj\.io/sync-wave}'
```

Expected: `"2"`.

### Flux

```sh
for dep in ocg-data-ingestion ocg-inventory-store ocg-telemetry-store; do
  echo "$dep: $(kubectl get deployment $dep -n <your-namespace> \
    -o jsonpath='{.metadata.annotations.kustomize\.toolkit\.fluxcd\.io/ssa}')"
done
```

Expected: `Merge` for each service.

## What you built

You have the Operational Context Graph managed by a GitOps CD system with annotations controlling rollout behavior. For ArgoCD, infrastructure resources are applied first, application services second, and connectors and collectors last. For Flux, server-side apply merges changes rather than overriding fields managed by other controllers.
