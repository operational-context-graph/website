---
title: "Welcome: Operational Context Graph"
date: 2026-12-07
tags:
  - announcement
layout: doc
---

Welcome to the Operational Context Graph.

<!-- more -->

Running a data center involves many systems. Each needs an up-to-date picture of the environment to do its job. Without a shared store, each system maintains its own copy of the operational state. Copies diverge, causing inconsistencies and blind spots.

The Operational Context Graph is a central store that receives data from every source and serves it through a single access-controlled API. It stores inventory, telemetry, and relationships, and builds a semantic network from them. It does not analyze or act on the data. Every consuming system reads from the same source and applies its own reasoning.

The project was originally built as part of the Autonomous Operations framework and has since been extracted as a standalone project, because a well-structured operational data store is useful on its own.

## Get started

The documentation is live on this site. The code and deployment instructions are in the [GitHub repository](https://github.com/operational-context-graph/operational-context-graph).

Contribution guides are in progress. If you want to follow the work or get involved, the repository is the place to start.
