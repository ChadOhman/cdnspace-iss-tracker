import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "ISS Tracker Privacy",
  description:
    "What ISS Tracker keeps in your browser, the cookies it sets, and the outside services your browser contacts.",
  openGraph: {
    title: "ISS Tracker Privacy",
    description:
      "What ISS Tracker keeps in your browser, the cookies it sets, and the outside services your browser contacts.",
  },
};

export default function PrivacyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
