<!--
SPDX-FileCopyrightText: 2026 SAP SE or an SAP affiliate company and Operational Context Graph contributors
SPDX-License-Identifier: Apache-2.0
-->
<script setup lang="ts">
import { onMounted, nextTick, watch } from "vue";
import { useData, useRouter } from "vitepress";
import mermaid from "mermaid";

const { isDark } = useData();
const router = useRouter();

function getMermaidConfig() {
  if (isDark.value) {
    return {
      startOnLoad: false,
      theme: "base" as const,
      themeVariables: {
        // OCG dark palette
        primaryColor: "#7a2318",
        primaryTextColor: "#f0ebe8",
        primaryBorderColor: "#c1412d",
        lineColor: "#e07060",
        secondaryColor: "#3a1a14",
        tertiaryColor: "#2a1510",
        background: "#1e1210",
        mainBkg: "#7a2318",
        nodeBorder: "#c1412d",
        clusterBkg: "#2a1510",
        clusterBorder: "#91412d",
        titleColor: "#f0ebe8",
        edgeLabelBackground: "#2a1510",
        attributeBackgroundColorEven: "#2a1510",
        attributeBackgroundColorOdd: "#3a1a14",
      },
    };
  }
  return {
    startOnLoad: false,
    theme: "base" as const,
    themeVariables: {
      // OCG light palette
      primaryColor: "#f5ddd9",
      primaryTextColor: "#2c1008",
      primaryBorderColor: "#c1412d",
      lineColor: "#c1412d",
      secondaryColor: "#fdf0ee",
      tertiaryColor: "#fef7f6",
      background: "#ffffff",
      mainBkg: "#f5ddd9",
      nodeBorder: "#c1412d",
      clusterBkg: "#fdf0ee",
      clusterBorder: "#e07060",
      titleColor: "#2c1008",
      edgeLabelBackground: "#fdf0ee",
      attributeBackgroundColorEven: "#fdf0ee",
      attributeBackgroundColorOdd: "#fef7f6",
    },
  };
}

async function renderMermaid() {
  await nextTick();
  mermaid.initialize(getMermaidConfig());
  document.querySelectorAll<HTMLElement>(".mermaid[data-processed]").forEach((el) => {
    el.removeAttribute("data-processed");
    el.innerHTML = el.getAttribute("data-source") ?? el.innerHTML;
  });
  mermaid.run({ querySelector: ".mermaid" });
}

onMounted(() => {
  document.querySelectorAll<HTMLElement>(".mermaid").forEach((el) => {
    if (!el.getAttribute("data-source")) {
      el.setAttribute("data-source", el.textContent ?? "");
    }
  });
  renderMermaid();
  router.onAfterRouteChanged = () => {
    nextTick().then(() => {
      document.querySelectorAll<HTMLElement>(".mermaid").forEach((el) => {
        if (!el.getAttribute("data-source")) {
          el.setAttribute("data-source", el.textContent ?? "");
        }
      });
      renderMermaid();
    });
  };
});

watch(isDark, () => renderMermaid());
</script>

<template>
  <div style="display: none" />
</template>
