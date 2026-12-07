<script setup lang="ts">
import { computed } from "vue";
import { useData, useRoute, withBase } from "vitepress";

interface BlogAuthor {
  name: string;
  login?: string;
  avatar?: string;
}

const { frontmatter } = useData();
const route = useRoute();

const isBlogPost = computed(() => {
  const path = route.path || "";
  if (!path.startsWith("/blog/")) return false;
  if (path === "/blog/" || path === "/blog/index.html") return false;
  return true;
});

const dateText = computed(() => {
  const raw = frontmatter.value.date;
  if (!raw) return undefined;
  const trimmed = String(raw).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (m) {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  }
  return trimmed;
});

const authors = computed<BlogAuthor[]>(() => {
  const raw = frontmatter.value.authors ?? frontmatter.value.author;
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .map((a: unknown) => {
      if (typeof a === "string") return { name: a };
      if (a && typeof a === "object") {
        const o = a as Record<string, unknown>;
        const login = typeof o.login === "string" ? o.login : undefined;
        return {
          name: typeof o.name === "string" ? o.name : login ?? "",
          login,
          avatar: login ? `https://github.com/${login}.png?size=40` : undefined,
        };
      }
      return null;
    })
    .filter((a): a is BlogAuthor => Boolean(a?.name));
});

const tags = computed<string[]>(() => {
  const raw = frontmatter.value.tags;
  if (!raw) return [];
  return (Array.isArray(raw) ? raw : [raw]).filter((t): t is string => typeof t === "string" && t.trim() !== "");
});

const hasMetadata = computed(() =>
  Boolean(dateText.value || authors.value.length || tags.value.length)
);

function getTagHref(tag: string): string {
  return withBase(`/blog/?tag=${encodeURIComponent(tag)}`);
}
</script>

<template>
  <div
    v-if="isBlogPost && hasMetadata"
    class="blog-post-meta"
    aria-label="Blog post metadata"
  >
    <div class="meta-primary">
      <span v-if="dateText" class="meta-date">{{ dateText }}</span>
      <div v-if="authors.length" class="meta-authors">
        <span class="meta-by">By</span>
        <ul class="author-list">
          <li v-for="author in authors" :key="author.login ?? author.name" class="author-item">
            <a
              v-if="author.login"
              class="author-pill"
              :href="`https://github.com/${author.login}`"
              target="_blank"
              rel="noopener noreferrer"
            >
              <img v-if="author.avatar" class="author-avatar" :src="author.avatar" :alt="`${author.name} avatar`" loading="lazy" />
              <span class="author-name">{{ author.name }}</span>
            </a>
            <span v-else class="author-pill author-pill-static">
              <span class="author-name">{{ author.name }}</span>
            </span>
          </li>
        </ul>
      </div>
    </div>
    <ul v-if="tags.length" class="meta-tags" aria-label="Blog post tags">
      <li v-for="tag in tags" :key="tag">
        <a class="meta-tag" :href="getTagHref(tag)">{{ tag }}</a>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.blog-post-meta {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  margin: 0 0 1.5rem;
  padding: 0.9rem 1rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
}

.meta-primary {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.meta-date {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--vp-c-text-1);
  line-height: 1.2;
}

.meta-authors {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
}

.meta-by {
  font-size: 0.86rem;
  font-weight: 600;
  color: var(--vp-c-text-2);
  flex-shrink: 0;
}

.author-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.author-item {
  display: flex;
  align-items: center;
}

.author-pill {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.1rem 0.45rem 0.1rem 0.1rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 999px;
  background: var(--vp-c-bg);
  text-decoration: none;
  color: var(--vp-c-text-1);
  font-size: 0.84rem;
  font-weight: 500;
}

.author-pill-static {
  padding: 0.1rem 0.6rem;
}

.author-pill:hover .author-name {
  text-decoration: underline;
}

.author-avatar {
  width: 1.6rem;
  height: 1.6rem;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}

.author-name {
  line-height: 1;
  white-space: nowrap;
}

.meta-tags {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.meta-tag {
  display: inline-flex;
  align-items: center;
  padding: 0.18rem 0.6rem;
  border: 1px solid var(--vp-c-brand-1);
  border-radius: 999px;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
  font-size: 0.76rem;
  font-weight: 600;
  text-decoration: none;
}

.meta-tag:hover {
  text-decoration: underline;
}
</style>
