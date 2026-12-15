import { defineConfig } from "vitepress";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { readdirSync, readFileSync, statSync } from "fs";
import type MarkdownIt from "markdown-it";

const __dirname = dirname(fileURLToPath(import.meta.url));

function mermaidFencePlugin(md: MarkdownIt) {
  const defaultFence = md.renderer.rules.fence?.bind(md.renderer.rules);
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (token.info.trim() === "mermaid") {
      return `<pre class="mermaid">${token.content}</pre>`;
    }
    return defaultFence
      ? defaultFence(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
  };
}

interface BlogPost {
  title: string;
  date: string;
  url: string;
}

function getBlogSidebar() {
  const blogDir = resolve(__dirname, "../blog");

  function collectMdFiles(dir: string): string[] {
    const results: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = resolve(dir, entry);
      if (statSync(full).isDirectory()) {
        results.push(...collectMdFiles(full));
      } else if (entry.endsWith(".md") && entry !== "index.md") {
        results.push(full);
      }
    }
    return results;
  }

  const posts: BlogPost[] = [];
  for (const file of collectMdFiles(blogDir)) {
    const content = readFileSync(file, "utf-8");
    const titleMatch = content.match(/^title:\s*["']?(.+?)["']?\s*$/m);
    const dateMatch = content.match(/^date:\s*(\S+)/m);
    const title = titleMatch?.[1] ?? file;
    const date = dateMatch?.[1] ?? "1970-01-01";
    const rel = file.slice(blogDir.length + 1).replace(/\\/g, "/");
    const url = "/blog/" + rel.replace(/\.md$/, ".html");
    posts.push({ title, date, url });
  }

  posts.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const byYear = new Map<string, BlogPost[]>();
  for (const post of posts) {
    const year = new Date(post.date).getFullYear().toString();
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year)!.push(post);
  }

  return Array.from(byYear.entries())
    .sort((a, b) => Number(b[0]) - Number(a[0]))
    .map(([year, yearPosts]) => ({
      text: year,
      items: yearPosts.map((p) => ({ text: p.title, link: p.url })),
    }));
}

// https://vitepress.dev/reference/site-config
export default defineConfig({
    markdown: {
      config: (md) => mermaidFencePlugin(md),
    },
    ignoreDeadLinks: [
      /^\.\/LICENSE$/,
      /^\.\/REUSE\.toml$/,
      /^\.\/AGENTS(\.md)?$/,
    ],
    title: "Operational Context Graph",
    head: [
      [
        "link",
        {
          rel: "icon",
          type: "image/svg+xml",
          href: "/assets/img/logo/operational-context-graph-icon-color.svg",
        },
      ],
    ],
    description: "Understand the semantics of your infrastructure.",
    lastUpdated: true,
    vite: {
      ssr: {
        // TODO: Remove the vite/esbuild "overrides" in package.json and this
        // ssr.noExternal workaround once vitepress ships a release that depends
        // on vite 6. vitepress 1.6.4 pins vite ^5.4.14, so the override forces
        // vite 6 out of its supported peer range. Track:
        // https://github.com/vuejs/vitepress/releases
        //
        // Bundle mermaid instead of externalizing it. Required since the
        // vite 6 override: vite 6 externalizes it during SSR build, which
        // breaks Rollup resolution. See package.json "overrides".
        noExternal: ["mermaid"],
      },
      resolve: {
        alias: [
          {
            find: /^.*\/VPFeature\.vue$/,
            replacement: resolve(__dirname, "./theme/VPFeature.vue"),
          },
        ],
      },
      optimizeDeps: {
        include: [
          "fastdom",
          "fastdom/extensions/fastdom-promised.js",
          "cytoscape-fcose",
          "dayjs/plugin/duration",
        ],
      },
    },
    themeConfig: {
      // https://vitepress.dev/reference/default-theme-config
      nav: [
        { text: "Home", link: "/" },
        { text: "Documentation", link: "/docs/", activeMatch: "/docs/" },
        { text: "Contribute", link: "/contribute/", activeMatch: "/contribute/" },
        { text: "Blog", link: "/blog/", activeMatch: "/blog/" },
      ],

      logo: {
        src: "/assets/img/logo/operational-context-graph-icon-color.svg",
        width: 24,
        height: 24,
      },

      socialLinks: [
        {
          icon: "github",
          link: "https://github.com/operational-context-graph",
        },
      ],

      sidebar: {
        "/blog/": getBlogSidebar(),
        "/contribute/": [
          {
            text: "How to Contribute",
            collapsed: false,
            link: "/contribute/how-to-contribute/",
            items: [],
          },
          {
            text: "ADRs",
            collapsed: true,
            link: "/contribute/adrs/",
            items: [
              { text: "ADR-001: Back pressure handling in Data Ingestion", link: "/contribute/adrs/adr-001-back-pressure" },
              { text: "ADR-002: Data Ingestion protocol design", link: "/contribute/adrs/adr-002-ingestion-protocol" },
              { text: "ADR-003: Canonical Data Model for Operational Context Graph", link: "/contribute/adrs/adr-003-canonical-data-model" },
              { text: "ADR-004: Schema Artifacts for Operational Context Graph", link: "/contribute/adrs/adr-004-schema-artifacts" },
              { text: "ADR-005: Source Mappings", link: "/contribute/adrs/adr-005-source-mappings" },
              { text: "ADR-006: Source Mapping Resolution", link: "/contribute/adrs/adr-006-source-mapping-resolution" },
              { text: "ADR-007: Storage for the Inventory Store", link: "/contribute/adrs/adr-007-inventory-store-storage" },
              { text: "ADR-008: Time-Series Database for the Telemetry Store", link: "/contribute/adrs/adr-008-telemetry-store-database" },
            ],
          },
          {
            text: "Implementation Details",
            collapsed: true,
            link: "/contribute/implementation-details/",
            items: [],
          },
        ],
        "/docs/": [
          {
            text: "Introduction",
            collapsed: true,
            link: "/docs/introduction/",
            items: [
              { text: "Context", link: "/docs/introduction/context" },
              { text: "Motivation", link: "/docs/introduction/motivation" },
              { text: "Components", link: "/docs/introduction/components" },
            ],
          },
          {
            text: "Architecture",
            collapsed: true,
            link: "/docs/architecture/",
            items: [
              {
                text: "Data Ingestion",
                collapsed: true,
                link: "/docs/architecture/data-ingestion/",
                items: [
                  {
                    text: "Ingestion Protocol",
                    link: "/docs/architecture/data-ingestion/ingestion-protocol",
                  },
                  {
                    text: "OTLP ingestion",
                    link: "/docs/architecture/data-ingestion/otlp-ingestion",
                  },
                  {
                    text: "Implementation",
                    link: "/docs/architecture/data-ingestion/ingestion-implementation",
                  },
                ],
              },
              {
                text: "Inventory Connector",
                link: "/docs/architecture/inventory-connector",
              },
              {
                text: "Inventory Store",
                link: "/docs/architecture/inventory-store",
              },
              { text: "OCM Bundle", link: "/docs/architecture/ocm-bundle" },
              {
                text: "Telemetry Store",
                link: "/docs/architecture/telemetry-store",
              },
            ],
          },
        ],
      },
    },
});
