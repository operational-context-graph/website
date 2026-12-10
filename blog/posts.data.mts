import { createContentLoader } from "vitepress";

export interface PostAuthor {
  name: string;
  login?: string;
}

export interface Post {
  title: string;
  url: string;
  date: string;
  excerpt: string | undefined;
  tags: string[];
  authors: PostAuthor[];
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
      .map((page) => {
        const raw = page.frontmatter.authors ?? page.frontmatter.author ?? [];
        const list = Array.isArray(raw) ? raw : [raw];
        const authors: PostAuthor[] = list
          .map((a: unknown) => {
            if (typeof a === "string") return { name: a };
            if (a && typeof a === "object") {
              const o = a as Record<string, unknown>;
              const login = typeof o.login === "string" ? o.login : undefined;
              return { name: typeof o.name === "string" ? o.name : login ?? "", login };
            }
            return null;
          })
          .filter((a): a is PostAuthor => Boolean(a?.name));
        const excerpt = page.frontmatter.excerpt
          ?? (page.excerpt
            ? page.excerpt.replace(/<h\d[^>]*>.*?<\/h\d>/gs, "").replace(/<[^>]+>/g, "").trim()
            : undefined);
        return {
          title: page.frontmatter.title ?? "",
          url: page.url,
          date: page.frontmatter.date ?? "",
          excerpt,
          tags: page.frontmatter.tags ?? [],
          authors,
        };
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  },
});
