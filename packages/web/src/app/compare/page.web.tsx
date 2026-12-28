/**
 * =============================================================================
 * From Flat to 3D
 * =============================================================================
 *
 * A page of the website only: `.web.tsx` files are left out of the desktop app.
 */

import type { Metadata } from "next";
import { CompareGallery } from "@/components/compare-slider";

const title = "From flat to 3D · Utraxis 3D";
const description = "Slide the bar between a logo, a sketch, pixels or a photo and the 3D shape that Utraxis 3D makes from it.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/compare" },
  openGraph: { title, description, url: "/compare", siteName: "Utraxis 3D", type: "website" },
};

export default function ComparePage() {
  return <CompareGallery />;
}
