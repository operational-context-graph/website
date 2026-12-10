---
title: "Welcome: Operational Context Graph"
date: 2026-12-08
excerpt: "The Operational Context Graph is a central store for inventory, telemetry, and relationships across your infrastructure. The project just published its initial codebase. This blog is where we share progress, updates, and news as the work moves forward."
authors:
  - name: Stefanie Lanz
    login: stefanielanz
tags:
  - announcement
layout: doc
---

# Welcome: Operational Context Graph

Welcome to the Operational Context Graph blog. The project just published its initial codebase, and we are glad you found us. This is where we will share updates, news, and progress as the work moves forward.

<!-- more -->

Running a data center involves many systems. Each needs an up-to-date picture of the environment to do its job. Without a shared store, each system maintains its own copy of the operational state. Copies diverge, causing inconsistencies and blind spots.

The Operational Context Graph is a central store that receives data from every source and serves it through a single access-controlled API. It stores inventory, telemetry, and relationships, and builds a semantic network from them. It does not analyze or act on the data. Every consuming system reads from the same source and applies its own reasoning.

The Operational Context Graph was initially created as part of the [Autonomous Operations framework (AO)](https://autonomous-operations.dev). The project has since been extracted as a standalone project, because a well-structured operational data store is useful on its own. Organizations that are not ready for or not interested in full autonomous operations still benefit from having one authoritative data source. They can integrate it with purpose-built tools for sustainability, compliance, capacity planning, or general infrastructure observability.

## Get started

The documentation is live on this site. The code and deployment instructions are in the [GitHub repository](https://github.com/operational-context-graph/operational-context-graph).

Contribution guides are in progress. If you want to follow the work or get involved, the repository is the place to start.
