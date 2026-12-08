---
layout: page
---

<script setup lang="ts">
import { data as posts } from "./posts.data.mts";
import { ref, computed } from "vue";

const selectedTag = ref<string | null>(null);

const allTags = computed(() => {
  const tags = new Set<string>();
  posts.forEach((p) => p.tags.forEach((t) => tags.add(t)));
  return Array.from(tags).sort();
});

const filtered = computed(() =>
  selectedTag.value
    ? posts.filter((p) => p.tags.includes(selectedTag.value!))
    : posts
);

function formatDate(date: string): string {
  return new Date(date).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}
</script>

<div class="blog-page">
  <div class="blog-header">
    <h1 class="blog-title">Blog</h1>
    <p class="blog-subtitle">Release notes, announcements, and updates from the Operational Context Graph project.</p>
  </div>

  <div class="blog-tags" v-if="allTags.length">
    <span class="tag-label">Filter posts by tag:</span>
    <button
      v-for="tag in allTags"
      :key="tag"
      :class="['tag', { active: selectedTag === tag }]"
      @click="selectedTag = selectedTag === tag ? null : tag"
    >{{ tag }}</button>
  </div>

  <div class="blog-list">
    <a v-for="post in filtered" :key="post.url" :href="post.url" class="blog-card">
      <div class="blog-card-meta">
        <span class="blog-card-date">{{ formatDate(post.date) }}</span>
        <span v-for="tag in post.tags" :key="tag" class="tag tag-sm">{{ tag }}</span>
      </div>
      <h2 class="blog-card-title">{{ post.title }}</h2>
      <p class="blog-card-excerpt" v-if="post.excerpt" v-html="post.excerpt" />
      <div class="blog-card-authors" v-if="post.authors.length">
        <a
          v-for="author in post.authors"
          :key="author.login ?? author.name"
          :href="author.login ? `https://github.com/${author.login}` : undefined"
          :class="['author', { 'author-link': !!author.login }]"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img v-if="author.login" class="author-avatar" :src="`https://github.com/${author.login}.png?size=40`" :alt="`${author.name} avatar`" loading="lazy" />
          <span>{{ author.name }}</span>
        </a>
      </div>
    </a>
  </div>
</div>

<style scoped>
.blog-page {
  max-width: 768px;
  margin: 0 auto;
  padding: 48px 24px 96px;
}

.blog-header {
  margin-bottom: 40px;
}

.blog-title {
  font-size: 1.75rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  margin: 0 0 8px;
  color: var(--vp-c-text-1);
}

.blog-subtitle {
  color: var(--vp-c-text-2);
  font-size: 1rem;
  line-height: 1.6;
  margin: 0;
}

.blog-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 32px;
}

.tag-label {
  font-size: 0.85rem;
  color: var(--vp-c-text-2);
}

.tag {
  display: inline-block;
  padding: 3px 12px;
  border-radius: 20px;
  font-size: 0.8rem;
  background: var(--vp-c-default-soft);
  color: var(--vp-c-text-2);
  border: 1px solid var(--vp-c-divider);
  line-height: 1.8;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}

.tag:hover,
.tag.active {
  background: rgba(193, 65, 45, 0.1);
  color: #c1412d;
  border-color: #c1412d;
}

.tag-sm {
  padding: 1px 8px;
  font-size: 0.75rem;
  cursor: default;
  pointer-events: none;
}

.blog-list {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.blog-card {
  display: block;
  padding: 24px 28px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
  text-decoration: none;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.blog-card:hover {
  border-color: rgba(193, 65, 45, 0.5);
  box-shadow: 0 4px 16px rgba(193, 65, 45, 0.07);
}

.blog-card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.blog-card-date {
  font-size: 0.82rem;
  color: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}

.blog-card-title {
  font-size: 1.15rem;
  font-weight: 600;
  color: var(--vp-c-text-1);
  margin: 0 0 10px;
  line-height: 1.4;
  border: none;
  padding: 0;
  transition: color 0.15s;
}

.blog-card:hover .blog-card-title {
  color: #c1412d;
}

.blog-card-excerpt {
  font-size: 0.9rem;
  color: var(--vp-c-text-2);
  margin: 0 0 14px;
  line-height: 1.65;
}

.blog-card-excerpt :deep(p) {
  margin: 0;
}

.blog-card-authors {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.author {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.82rem;
  color: var(--vp-c-text-2);
  text-decoration: none;
}

.author-link:hover span {
  text-decoration: underline;
}

.author-avatar {
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}

@media (max-width: 640px) {
  .blog-page {
    padding: 32px 16px 64px;
  }
}
</style>
