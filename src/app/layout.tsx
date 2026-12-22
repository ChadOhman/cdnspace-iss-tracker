import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { JetBrains_Mono } from "next/font/google";
import { LocaleProvider } from "@/context/LocaleContext";
import { TimeProvider } from "@/context/TimeContext";
import { EventProvider } from "@/context/EventContext";
import { UnitsProvider } from "@/context/UnitsContext";
import { BuyMeACoffee } from "@/components/BuyMeACoffee";
import { SkipLink } from "@/components/SkipLink";
import { PAGE_LANGUAGE } from "@/lib/i18n";
import { preferencesFromCookies } from "@/lib/server-preferences";
import "./globals.css";

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://iss.cdnspace.ca"),
  title: "ISS Tracker — Live Dashboard",
  description:
    "Real-time International Space Station tracking dashboard. Live telemetry, crew schedules, and orbital data.",
  icons: {
    icon: "/ISS_emblem.png",
    apple: "/ISS_emblem.png",
  },
  openGraph: {
    title: "ISS Tracker — Live Dashboard",
    description:
      "Real-time International Space Station tracking dashboard. Live telemetry, crew schedules, and orbital data.",
    url: "https://iss.cdnspace.ca",
    siteName: "ISS Tracker",
    locale: "en_CA",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "ISS Tracker — Live Dashboard",
    description:
      "Real-time International Space Station tracking dashboard. Live telemetry, crew schedules, and orbital data.",
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0e14",
  width: "device-width",
  initialScale: 1,
  // Note: no maximumScale — users must be able to pinch-zoom (WCAG 1.4.4).
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The reader's saved language, units and clock, from their cookies, so the
  // page arrives the way they left it. Reading cookies means every page is
  // rendered for each request and none is built ahead of time.
  const cookieStore = await cookies();
  const preferences = preferencesFromCookies((name) => cookieStore.get(name)?.value);

  return (
    <html lang={PAGE_LANGUAGE[preferences.locale]} className={jetbrainsMono.variable}>
      <head>
        <link
          rel="stylesheet"
          href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
          integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="
          crossOrigin=""
        />
      </head>
      <body>
        <LocaleProvider initialLocale={preferences.locale}>
          <SkipLink />
          <TimeProvider initialClock={preferences.clock} initialZone={preferences.zone}>
            <EventProvider>
              <UnitsProvider initialUnits={preferences.units}>
                <main id="main">{children}</main>
                <BuyMeACoffee />
              </UnitsProvider>
            </EventProvider>
          </TimeProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
