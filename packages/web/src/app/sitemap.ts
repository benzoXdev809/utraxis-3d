import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/** The editor, and the page that shows what it makes. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${siteUrl}/` }, { url: `${siteUrl}/compare` }];
}
