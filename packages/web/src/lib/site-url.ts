/**
 * =============================================================================
 * Site Address
 * =============================================================================
 *
 * The public address of the website, used by the link preview, the robots file
 * and the site map. `NEXT_PUBLIC_SITE_URL` wins; on Vercel the production
 * domain is known without it.
 */

const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export const siteUrl = (
  process.env.NEXT_PUBLIC_SITE_URL || (vercel ? `https://${vercel}` : "http://localhost:3000")
).replace(/\/+$/, "");
