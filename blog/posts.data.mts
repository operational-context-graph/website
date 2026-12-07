import { createContentLoader } from "vitepress";

export interface Post {
  title: string;
  url: string;
  date: string;
  excerpt: string | undefined;
  tags: string[];
  authors: string[];
}

export interface ArchiveMonth {
  label: string;
  posts: { title: string; url: string }[];
}

export interface ArchiveYear {
  year: string;
  months: ArchiveMonth[];
}

declare const data: Post[];
export { data };

export default createContentLoader("blog/**/*.md", {
  excerpt: true,
  transform(raw): Post[] {
    return raw
      .filter((page) => {
          const u = page.url;
          if (u === "/blog/" || u === "/blog/index.html") return false;
          if (/^\/blog\/\d{4}\/?(?:index\.html)?$/.test(u)) return false;
          if (/^\/blog\/\d{4}\/\d{2}\/?(?:index\.html)?$/.test(u)) return false;
          return true;
        })
      .map((page) => ({
        title: page.frontmatter.title ?? "",
        url: page.url,
        date: page.frontmatter.date ?? "",
        excerpt: page.excerpt,
        tags: page.frontmatter.tags ?? [],
        authors: page.frontmatter.authors ?? [],
      }))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  },
});
