---
title: "Operational Context Graph is now open source"
date: 2026-12-07
tags:
  - announcement
authors:
  - OCG Team
layout: doc
---

The Operational Context Graph is now open source. This is the first public milestone of a project we have been building to solve a problem that keeps coming up in large-scale infrastructure operations: the data is there, but it is scattered.

<!-- more -->

Telemetry lives in one system. Inventory lives in another. Runbooks, recorded actions, and policies live somewhere else. When something goes wrong, operators spend the first hour just assembling a picture of what is happening and what relates to what.

The Operational Context Graph is a central store that holds all of this together — telemetry, inventory, relationships, and a live semantic knowledge graph — through a single access-controlled API. Consuming systems read from it and apply their own reasoning. OCG stores and serves data. It does not analyze, decide, or act.

## What is in this release

The 0.0.1 release ships the core services:

- **Data Ingestion** — accepts inventory and telemetry records over gRPC and OTLP
- **Inventory Store** — stores assets, relationships, and schema
- **Telemetry Store** — stores time-series telemetry backed by Apache Doris
- **Inventory Connector** — reads NetBox records and delivers them to Data Ingestion

All components are published as container images to `ghcr.io/operational-context-graph` and deployable via the Helm chart in the [operational-context-graph](https://github.com/operational-context-graph/operational-context-graph) repository.

## Get involved

The project is open for contributions. If you are interested in following the work or getting involved, start with the [GitHub repository](https://github.com/operational-context-graph/operational-context-graph).
