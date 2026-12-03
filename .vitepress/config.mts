import { defineConfig } from "vitepress";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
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
        "/docs/": [
          {
            text: "Tutorials",
            collapsed: false,
            items: [
              {
                text: "Deploy on Kubernetes",
                link: "/docs/tutorials/deploy-ocg-on-kubernetes",
              },
            ],
          },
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
