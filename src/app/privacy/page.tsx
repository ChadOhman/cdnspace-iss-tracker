"use client";

import Link from "next/link";
import { useLocale } from "@/context/LocaleContext";
import { PAGE_LANGUAGE } from "@/lib/i18n";
import {
  CLOUDFLARE_ANALYTICS_URL,
  PRIVACY_CONTACT,
  PRIVACY_COOKIES,
  PRIVACY_OTHER_KEYS,
  PRIVACY_STORAGE_KEYS,
  formatCheckedDate,
} from "@/lib/privacy-note";

const heading: React.CSSProperties = {
  color: "var(--color-accent-cyan, #00e5ff)",
  fontSize: 13,
  letterSpacing: "0.1em",
  textTransform: "uppercase",
  margin: "32px 0 10px",
};

const paragraph: React.CSSProperties = { margin: "0 0 12px" };

const list: React.CSSProperties = { margin: "0 0 12px", paddingLeft: 20, listStyle: "disc" };

const link: React.CSSProperties = { color: "var(--color-accent-cyan, #00e5ff)" };

export default function PrivacyPage() {
  const { t, locale } = useLocale();
  const checked = t("privacy.checked").replace("{date}", formatCheckedDate(PAGE_LANGUAGE[locale]));

  return (
    <div
      className="scrollable-page"
      style={{ minHeight: "100vh", background: "#0a0e14", color: "#e2e8f0" }}
    >
      <div
        style={{
          height: 48,
          background: "rgba(0,0,0,0.6)",
          borderBottom: "1px solid rgba(0,229,255,0.2)",
          display: "flex",
          alignItems: "center",
          padding: "0 16px",
          gap: 16,
        }}
      >
        <Link
          href="/"
          style={{
            color: "#00e5ff",
            textDecoration: "none",
            fontSize: 11,
            letterSpacing: "0.05em",
            border: "1px solid rgba(0,229,255,0.3)",
            padding: "2px 8px",
            borderRadius: 3,
          }}
        >
          &larr; {t("pages.dashboard")}
        </Link>
      </div>

      <div style={{ maxWidth: 720, margin: "0 auto", padding: "32px 16px 64px", fontSize: 14, lineHeight: 1.7 }}>
        <h1 style={{ fontSize: 22, letterSpacing: "0.04em", margin: "0 0 12px" }}>{t("privacy.title")}</h1>
        <p style={paragraph}>{t("privacy.intro")}</p>
        <p style={{ ...paragraph, color: "#94adc4", fontSize: 12 }}>{checked}</p>

        <h2 style={heading}>{t("privacy.cookiesTitle")}</h2>
        <p style={paragraph}>{t("privacy.cookiesBody")}</p>
        <ul style={list}>
          {PRIVACY_COOKIES.map(({ name, key }) => (
            <li key={name}>
              <code style={{ color: "#00e5ff", fontSize: 13 }}>{name}</code> {t(key)}
            </li>
          ))}
        </ul>

        <h2 style={heading}>{t("privacy.storageTitle")}</h2>
        <p style={paragraph}>{t("privacy.storageBody")}</p>
        <ul style={list}>
          {PRIVACY_STORAGE_KEYS.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
        <p style={paragraph}>{t("privacy.storageClear")}</p>

        <h2 style={heading}>{t("privacy.locationTitle")}</h2>
        <p style={paragraph}>{t("privacy.locationBody")}</p>
        <p style={paragraph}>{t("privacy.alertsBody")}</p>

        <h2 style={heading}>{t("privacy.deliveryTitle")}</h2>
        <p style={paragraph}>{t("privacy.deliveryBody")}</p>
        <p style={paragraph}>
          {t("privacy.analyticsBody")} (
          <a href={CLOUDFLARE_ANALYTICS_URL} target="_blank" rel="noopener noreferrer" style={link}>
            {t("privacy.analyticsSource")}
          </a>
          )
        </p>
        <p style={paragraph}>{t("privacy.databaseBody")}</p>

        <h2 style={heading}>{t("privacy.onlineTitle")}</h2>
        <p style={paragraph}>{t("privacy.onlineBody")}</p>

        <h2 style={heading}>{t("privacy.othersTitle")}</h2>
        <ul style={list}>
          {PRIVACY_OTHER_KEYS.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
        <p style={paragraph}>{t("privacy.othersBody")}</p>

        <h2 style={heading}>{t("privacy.contactTitle")}</h2>
        <p style={paragraph}>
          {t("privacy.contactBody")}{" "}
          <a href={`mailto:${PRIVACY_CONTACT}?subject=ISS%20Tracker%20Privacy`} style={link}>
            {PRIVACY_CONTACT}
          </a>
        </p>
      </div>
    </div>
  );
}
