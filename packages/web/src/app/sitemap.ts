import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/** The editor is a single page. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${siteUrl}/` }];
}
