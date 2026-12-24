"use client";

import Link from "next/link";
import { useLocale } from "@/context/LocaleContext";
import { useBuildCheck } from "@/hooks/useBuildCheck";
import { API_ENDPOINTS, type ApiEndpoint } from "@/lib/api-reference";

const publicEndpoints = API_ENDPOINTS.filter((ep) => !ep.admin);
const adminEndpoints = API_ENDPOINTS.filter((ep) => ep.admin);

const methodColors: Record<string, string> = {
  GET: "#00e5ff",
  POST: "#00ff88",
  PUT: "#ffd700",
  DELETE: "#ff3d3d",
};

function EndpointCard({ ep, t }: { ep: ApiEndpoint; t: (key: string) => string }) {
  return (
    <div style={{
      background: "rgba(0,0,0,0.3)",
      border: "1px solid rgba(255,255,255,0.07)",
      borderRadius: 6,
      overflow: "hidden",
    }}>
      {/* Endpoint header */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 16px",
        borderBottom: "1px solid rgba(255,255,255,0.06)",
        background: "rgba(255,255,255,0.02)",
      }}>
        <span style={{
          fontSize: 10,
          fontWeight: 700,
          color: methodColors[ep.method] ?? "#e2e8f0",
          letterSpacing: "0.06em",
          minWidth: 40,
        }}>
          {ep.method}
        </span>
        <span style={{ fontSize: 12, color: "#e2e8f0", fontFamily: "monospace" }}>{ep.path}</span>
      </div>

      <div style={{ padding: "12px 16px" }}>
        <p style={{ fontSize: 11, color: "#8892a4", margin: "0 0 10px 0", lineHeight: 1.6 }}>{ep.description}</p>

        {ep.params && ep.params.length > 0 && (
          <div style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 9, color: "#00e5ff", letterSpacing: "0.08em", marginBottom: 6 }}>{t("pages.parameters")}</div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10 }}>
                <thead>
                  <tr>
                    {["Name", "In", "Type", "Required", "Description"].map((h) => (
                      <th key={h} style={{ textAlign: "left", color: "#4a5568", padding: "3px 8px", borderBottom: "1px solid rgba(255,255,255,0.06)", fontWeight: 400, letterSpacing: "0.04em", fontSize: 9 }}>{h.toUpperCase()}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ep.params.map((p) => (
                    <tr key={p.name}>
                      <td style={{ padding: "4px 8px", color: "#00e5ff", fontFamily: "monospace" }}>{p.name}</td>
                      <td style={{ padding: "4px 8px", color: "#8892a4" }}>{p.where}</td>
                      <td style={{ padding: "4px 8px", color: "#8892a4" }}>{p.type}</td>
                      <td style={{ padding: "4px 8px", color: p.required ? "#00ff88" : "#4a5568" }}>{p.required ? "yes" : "no"}</td>
                      <td style={{ padding: "4px 8px", color: "#8892a4" }}>{p.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div>
          <div style={{ fontSize: 9, color: "#00e5ff", letterSpacing: "0.08em", marginBottom: 6 }}>{t("pages.response")}</div>
          <pre style={{
            background: "rgba(0,0,0,0.4)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: 4,
            padding: "10px 12px",
            fontSize: 10,
            color: "#8892a4",
            overflow: "auto",
            margin: 0,
            lineHeight: 1.5,
            whiteSpace: "pre-wrap",
          }}>
            {ep.response}
          </pre>
        </div>

        {ep.errors && ep.errors.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 9, color: "#00e5ff", letterSpacing: "0.08em", marginBottom: 6 }}>{t("pages.errors")}</div>
            <ul style={{ margin: 0, padding: 0, listStyle: "none", fontSize: 10, color: "#8892a4", lineHeight: 1.7 }}>
              {ep.errors.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ApiDocsPage() {
  useBuildCheck([]);
  const { t } = useLocale();
  return (
    <div className="scrollable-page" style={{ width: "100vw", minHeight: "100vh", background: "#0a0e14", fontFamily: "monospace", color: "#e2e8f0" }}>
      {/* Header */}
      <div style={{
        height: 48,
        background: "rgba(0,0,0,0.6)",
        borderBottom: "1px solid rgba(0,229,255,0.2)",
        display: "flex",
        alignItems: "center",
        padding: "0 16px",
        gap: 16,
      }}>
        <Link href="/" style={{ color: "#00e5ff", textDecoration: "none", fontSize: 11, letterSpacing: "0.05em", border: "1px solid rgba(0,229,255,0.3)", padding: "2px 8px", borderRadius: 3 }}>
          &larr; {t("pages.dashboard")}
        </Link>
        <span style={{ color: "#00e5ff", fontSize: 13, letterSpacing: "0.1em" }}>{t("pages.apiReference")}</span>
      </div>

      <div style={{ maxWidth: 900, margin: "0 auto", padding: "32px 16px" }}>
        <div style={{ fontSize: 10, color: "#8892a4", letterSpacing: "0.04em", marginBottom: 24, lineHeight: 1.8 }}>
          <div>
            Base URL: <span style={{ color: "#00e5ff" }}>https://iss.cdnspace.ca</span> &nbsp;|&nbsp;
            No key needed &nbsp;|&nbsp;
            Responses are JSON &nbsp;|&nbsp;
            Times are Unix milliseconds, UTC
          </div>
          <div>
            An error is a 4xx or 5xx status with <span style={{ color: "#e2e8f0" }}>{'{ "error": string }'}</span>.
          </div>
          <div>
            No cross-origin headers are sent, so a script on another website cannot read these responses in a browser. Call them from a server or a script of your own.
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {publicEndpoints.map((ep) => (
            <EndpointCard key={`${ep.method}-${ep.path}`} ep={ep} t={t} />
          ))}
        </div>

        <h2 style={{ fontSize: 11, color: "#00e5ff", letterSpacing: "0.1em", fontWeight: 400, margin: "32px 0 6px" }}>
          OPERATOR ENDPOINTS
        </h2>
        <p style={{ fontSize: 10, color: "#8892a4", margin: "0 0 16px", lineHeight: 1.6 }}>
          These manage the site&apos;s events and need the operator&apos;s token. They are listed for completeness, not for public use.
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {adminEndpoints.map((ep) => (
            <EndpointCard key={`${ep.method}-${ep.path}`} ep={ep} t={t} />
          ))}
        </div>
      </div>
    </div>
  );
}
