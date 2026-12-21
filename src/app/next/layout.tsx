import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./next.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ISS Tracker — New dashboard preview",
  description: "Preview of the redesigned ISS Tracker dashboard.",
  // A preview of work in progress: keep it out of search results.
  robots: { index: false, follow: false },
};

export default function NextDashboardLayout({ children }: { children: React.ReactNode }) {
  // `scrollable-page` opts this route out of the classic dashboard's fixed,
  // non-scrolling viewport (see globals.css).
  return <div className={`${inter.variable} nx scrollable-page`}>{children}</div>;
}
