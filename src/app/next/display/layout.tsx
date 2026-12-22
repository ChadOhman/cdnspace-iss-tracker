import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "ISS Tracker — Wall display",
  description: "A hands-off, full-screen view of the International Space Station for a TV or kiosk.",
  // Part of the preview of the new dashboard: keep it out of search results.
  robots: { index: false, follow: false },
};

export default function WallDisplayLayout({ children }: { children: React.ReactNode }) {
  return children;
}
