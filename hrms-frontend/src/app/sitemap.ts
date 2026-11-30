import type { MetadataRoute } from "next";
import { getSiteConfig, getPublishedPages, getSiteBaseUrl } from "@/lib/cms-server";

/** DB-driven sitemap: landing page + every published CMS page. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [site, pages] = await Promise.all([getSiteConfig(), getPublishedPages()]);
  const base = getSiteBaseUrl(site.seo?.canonicalUrl);

  const entries: MetadataRoute.Sitemap = [
    {
      url: `${base}/`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
  ];

  for (const p of pages) {
    entries.push({
      url: `${base}/${p.slug}`,
      lastModified: new Date((p as any).updatedAt || new Date()),
      changeFrequency: "monthly",
      priority: 0.6,
    });
  }

  return entries;
}
