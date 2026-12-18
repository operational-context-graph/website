---
title: Deploy the Operational Context Graph on Kubernetes
---

# Deploy the Operational Context Graph on Kubernetes

By the end of this tutorial, you will have the Operational Context Graph running on a Kubernetes cluster with all core services healthy and verified.

## Prerequisites

- [`kubectl`](https://kubernetes.io/docs/tasks/tools/) configured against your target cluster
- [`helm`](https://helm.sh/docs/intro/install/) v3
- Kubernetes 1.27 or later
- A default storage class that supports `ReadWriteOnce` volumes
- At least 12 CPU / 24 Gi RAM / 45 Gi persistent storage available in the cluster

All Operational Context Graph container images are published to `ghcr.io/operational-context-graph`. No authentication is required to pull them.

## Step 1 — Install the Doris Operator

Install the [Doris Operator](https://doris.apache.org/docs/4.x/install/deploy-on-kubernetes/intro) once into its own namespace. It manages the Doris cluster that the Operational Context Graph uses for the Telemetry Store.

```sh
helm install doris-operator \
  --repo https://charts.selectdb.com \
  doris-operator \
  --version 25.8.0 \
  --namespace doris-operator \
  --create-namespace
```

Wait until the operator pod is `Running`.

```sh
kubectl get pods -n doris-operator
```

Expected: one pod with status `Running`.

## Step 2 — Create a namespace

```sh
kubectl create namespace <your-namespace>
```

Expected: `namespace/<your-namespace> created`.

## Step 3 — Create the PostgreSQL secret

> **Note:** The commands in this tutorial create Kubernetes Secrets directly. Production deployments typically populate secrets from a central vault.

```sh
kubectl create secret generic postgres-secret \
  --from-literal=password=<your-postgres-password> \
  -n <your-namespace> --dry-run=client -o yaml | kubectl apply -f -
```

Expected: `secret/postgres-secret created`.

## Step 4 — Deploy the core services

Clone the repository at the 0.0.1 release tag.

```sh
git clone --depth 1 --branch 0.0.1 \
  https://github.com/operational-context-graph/operational-context-graph.git
cd operational-context-graph
```

Install the chart with the Telemetry Store and Inventory Connector disabled.

```sh
helm upgrade --install ocg helm/ \
  --namespace <your-namespace> \
  --set telemetry-store.enabled=false \
  --set inventory-connector.enabled=false
```

Wait until the Doris cluster is healthy.

```sh
kubectl get doriscluster -n <your-namespace>
```

Expected: FE shows `Available`, BE shows `Alive=true`.

## Step 5 — Set the Doris root password and create the database

```sh
kubectl exec -n <your-namespace> ocg-doris-fe-0 \
  -- mysql -h 127.0.0.1 -P 9030 -u root \
  -e "SET PASSWORD FOR 'root'@'%' = PASSWORD('<your-doris-password>');"
```

Expected: no output on success.

Create the database.

```sh
kubectl exec -n <your-namespace> ocg-doris-fe-0 \
  -- mysql -h 127.0.0.1 -P 9030 -u root \
  -e "CREATE DATABASE IF NOT EXISTS <your-db-name>;"
```

Expected: no output on success.

Grant the stream-load user access.

```sh
kubectl exec -n <your-namespace> ocg-doris-fe-0 \
  -- mysql -h 127.0.0.1 -P 9030 -u root \
  -e "GRANT LOAD_PRIV ON <your-db-name>.* TO 'root'@'%'; GRANT SELECT_PRIV ON <your-db-name>.* TO 'root'@'%';"
```

Expected: no output on success.

## Step 6 — Create the Telemetry Store secrets

```sh
kubectl create secret generic telemetry-store-doris-secret \
  --from-literal=DORIS_STREAM_LOAD_URL="http://ocg-doris-fe-service:8030" \
  --from-literal=DORIS_STREAM_LOAD_USER="root" \
  --from-literal=DORIS_STREAM_LOAD_PASSWORD="<your-doris-password>" \
  -n <your-namespace> --dry-run=client -o yaml | kubectl apply -f -
```

Expected: `secret/telemetry-store-doris-secret created`.

```sh
kubectl create secret generic telemetry-store-doris-read-secret \
  --from-literal=DORIS_DSN="root:<your-doris-password>@tcp(ocg-doris-fe-service:9030)/<your-db-name>" \
  -n <your-namespace> --dry-run=client -o yaml | kubectl apply -f -
```

Expected: `secret/telemetry-store-doris-read-secret created`.

```sh
kubectl create secret generic telemetry-store-doris-ddl-secret \
  --from-literal=DORIS_MIGRATE_DSN="root:<your-doris-password>@tcp(ocg-doris-fe-service:9030)/<your-db-name>" \
  -n <your-namespace> --dry-run=client -o yaml | kubectl apply -f -
```

Expected: `secret/telemetry-store-doris-ddl-secret created`.

## Step 7 — Enable the Telemetry Store and upgrade

Run this from the `operational-context-graph` directory you cloned in Step 4.

```sh
helm upgrade --install ocg helm/ \
  --namespace <your-namespace> \
  --set telemetry-store.env.DORIS_DATABASE=<your-db-name>
```

Wait until all pods are running.

```sh
kubectl get pods -n <your-namespace>
```

Expected: all pods in `Running` state.

## Step 8 — Verify the deployment

Check the Doris cluster state.

```sh
kubectl get doriscluster -n <your-namespace>
```

Expected: FE shows `Available`, BE shows `Alive=true`.

Verify each core service is healthy.

```sh
kubectl port-forward -n <your-namespace> svc/ocg-data-ingestion 8080:8080 &
curl -sf http://localhost:8080/healthz && echo "data-ingestion: ok"

kubectl port-forward -n <your-namespace> svc/ocg-inventory-store 8081:8080 &
curl -sf http://localhost:8081/health && echo "inventory-store: ok"

kubectl port-forward -n <your-namespace> svc/ocg-telemetry-store 8082:8080 &
curl -sf http://localhost:8082/healthz && echo "telemetry-store: ok"
```

Expected: each service prints `ok`.

## What you built

You have the Operational Context Graph running on Kubernetes with the data-ingestion, inventory-store, and telemetry-store services healthy. The Operational Context Graph is ready to receive inventory data and telemetry.

## Next steps

If you manage this deployment through a GitOps CD system such as ArgoCD or Flux, see [Deploy the Operational Context Graph with ArgoCD or Flux](./deploy-ocg-with-argocd-or-flux.md).
