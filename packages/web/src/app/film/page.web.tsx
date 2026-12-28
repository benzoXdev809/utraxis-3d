/**
 * =============================================================================
 * The Film
 * =============================================================================
 *
 * The presentation of Utraxis 3D, on the website only: `.web.tsx` files and
 * `public/film` are left out of the desktop app. `tools/trailer` makes it.
 */

import type { Metadata } from "next";
import { FilmPage } from "@/components/film-page";

const title = "The film · Utraxis 3D";
const description = "One minute with Utraxis 3D: a word, a sketch, a picture and a cathedral of 1,106 parts rise into 3D. Every image is made by the tool itself.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/film" },
  openGraph: {
    title, description, url: "/film", siteName: "Utraxis 3D", type: "video.other",
    images: [{ url: "/film/poster.jpg", width: 1920, height: 1080 }],
    videos: [{ url: "/film/utraxis-3d.mp4", width: 1920, height: 1080, type: "video/mp4" }],
  },
  twitter: { card: "summary_large_image", title, description, images: ["/film/poster.jpg"] },
};

export default function Page() {
  return <FilmPage />;
}
