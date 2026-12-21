/**
 * Small inline SVG country flag.
 *
 * Flag emoji (regional-indicator pairs) have no glyphs on Windows, where they
 * render as two letters — "🇷🇺🇺🇸" became "RUUS" in the top bar. Drawing the
 * flags ourselves makes them look the same on every platform.
 */

const FLAG_NAMES: Record<string, string> = {
  us: "United States",
  ru: "Russia",
  jp: "Japan",
  it: "Italy",
  ca: "Canada",
  de: "Germany",
  fr: "France",
  gb: "United Kingdom",
};

function hBands(colors: [string, string, string]) {
  return colors.map((c, i) => (
    <rect key={c + i} x="0" y={(i * 20) / 3} width="30" height={20 / 3 + 0.1} fill={c} />
  ));
}

function vBands(colors: [string, string, string]) {
  return colors.map((c, i) => (
    <rect key={c + i} x={i * 10} y="0" width="10.1" height="20" fill={c} />
  ));
}

/** Flag artwork on a 30×20 canvas. */
const FLAG_ART: Record<string, React.ReactNode> = {
  ru: hBands(["#ffffff", "#0039a6", "#d52b1e"]),
  de: hBands(["#000000", "#dd0000", "#ffce00"]),
  fr: vBands(["#0055a4", "#ffffff", "#ef4135"]),
  it: vBands(["#009246", "#ffffff", "#ce2b37"]),
  jp: (
    <>
      <rect width="30" height="20" fill="#ffffff" />
      <circle cx="15" cy="10" r="6" fill="#bc002d" />
    </>
  ),
  us: (
    <>
      <rect width="30" height="20" fill="#b22234" />
      {[1, 3, 5, 7, 9, 11].map((i) => (
        <rect key={i} x="0" y={(i * 20) / 13} width="30" height={20 / 13} fill="#ffffff" />
      ))}
      <rect width="13" height={(7 * 20) / 13} fill="#3c3b6e" />
      {[2.2, 5.4, 8.6].map((cy) =>
        [2.2, 5.1, 8, 10.9].map((cx) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="0.8" fill="#ffffff" />
        ))
      )}
    </>
  ),
  ca: (
    <>
      <rect width="30" height="20" fill="#ffffff" />
      <rect width="7.5" height="20" fill="#d80621" />
      <rect x="22.5" width="7.5" height="20" fill="#d80621" />
      <path
        fill="#d80621"
        d="M15 4.5l1.1 2.1 1.3-.5-.4 2.7 1.6-1.2.4 1 1.6-.2-.6 2 .8.5-3.2 2.3.4 1.2-2.6-.4v2h-.8v-2l-2.6.4.4-1.2-3.2-2.3.8-.5-.6-2 1.6.2.4-1 1.6 1.2-.4-2.7 1.3.5z"
      />
    </>
  ),
  gb: (
    <>
      <rect width="30" height="20" fill="#012169" />
      <path d="M0 0l30 20M30 0L0 20" stroke="#ffffff" strokeWidth="4" />
      <path d="M0 0l30 20M30 0L0 20" stroke="#c8102e" strokeWidth="1.6" />
      <path d="M15 0v20M0 10h30" stroke="#ffffff" strokeWidth="6.6" />
      <path d="M15 0v20M0 10h30" stroke="#c8102e" strokeWidth="4" />
    </>
  ),
};

interface FlagProps {
  /** Lower-case ISO 3166-1 alpha-2 country code, e.g. "ca". */
  code: string | null | undefined;
  /** Rendered height in px; width follows the 3:2 flag ratio. */
  size?: number;
}

export default function Flag({ code, size = 14 }: FlagProps) {
  const key = (code ?? "").toLowerCase();
  const art = FLAG_ART[key];
  const width = Math.round(size * 1.5);

  if (!art) {
    // Unknown country: show the code itself rather than a blank or wrong flag.
    return (
      <span
        title={key ? key.toUpperCase() : undefined}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width,
          height: size,
          flexShrink: 0,
          border: "1px solid var(--color-border-subtle)",
          borderRadius: 2,
          color: "var(--color-text-muted)",
          fontSize: Math.max(7, Math.round(size * 0.6)),
          fontWeight: 700,
          lineHeight: 1,
          verticalAlign: "middle",
        }}
      >
        {key ? key.toUpperCase() : "?"}
      </span>
    );
  }

  const name = FLAG_NAMES[key] ?? key.toUpperCase();
  return (
    <svg
      viewBox="0 0 30 20"
      width={width}
      height={size}
      role="img"
      aria-label={name}
      style={{
        display: "inline-block",
        flexShrink: 0,
        borderRadius: 2,
        verticalAlign: "middle",
        boxShadow: "0 0 0 1px rgba(255,255,255,0.18)",
      }}
    >
      <title>{name}</title>
      {art}
    </svg>
  );
}
