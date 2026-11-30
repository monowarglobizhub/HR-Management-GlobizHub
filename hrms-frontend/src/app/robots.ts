import type { MetadataRoute } from "next";
import { getSiteConfig, getSiteBaseUrl } from "@/lib/cms-server";

/** DB-driven robots.txt (robots directive is super-admin editable). */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const site = await getSiteConfig();
  const base = getSiteBaseUrl(site.seo?.canonicalUrl);
  const robotsDirective = site.seo?.robots || "index, follow";
  const allow = robotsDirective.toLowerCase().includes("noindex") ? false : true;

  return {
    rules: allow
      ? [{ userAgent: "*", allow: "/" }]
      : [{ userAgent: "*", disallow: "/" }],
    sitemap: `${base}/sitemap.xml`,
  };
}
