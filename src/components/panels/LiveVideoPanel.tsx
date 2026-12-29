"use client";

import { useState, useEffect, useRef } from "react";
import PanelFrame from "@/components/shared/PanelFrame";
import { useLocale } from "@/context/LocaleContext";

interface Stream {
  id: string;
  label: string;
  videoId: string;
}

// Seed list used until /api/live-streams resolves the current ids (and if it
// fails). The API resolves each channel's CURRENT live video so the embed
// self-heals when NASA/Sen rotate their stream ids.
const FALLBACK_STREAMS: Stream[] = [
  { id: "nasa", label: "NASA ISS", videoId: "uwXgcTc8oY8" },
  { id: "sen", label: "Sen 4K", videoId: "fO9e9jnhYK8" },
];

export default function LiveVideoPanel() {
  const { t } = useLocale();
  const [streams, setStreams] = useState<Stream[]>(FALLBACK_STREAMS);
  const [activeIdx, setActiveIdx] = useState(0);
  // The player is added in the browser, and only while this panel is on
  // screen. Its address carries the time (below), so one drawn on the server
  // could never match the browser's. And the classic page holds this panel
  // twice, once for phones and once for wider screens, with one of the two
  // hidden: a player there would stream the video a second time, unseen.
  const boxRef = useRef<HTMLDivElement>(null);
  const [displayed, setDisplayed] = useState(false);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    if (typeof ResizeObserver === "undefined") {
      // A browser that cannot tell shows the player wherever the panel is.
      const timer = setTimeout(() => setDisplayed(true), 0);
      return () => clearTimeout(timer);
    }
    // A hidden panel has no width. This also reports the first size, and
    // again whenever the layout shows or hides the panel.
    const observer = new ResizeObserver((entries) => {
      const last = entries[entries.length - 1];
      setDisplayed(last.contentRect.width > 0);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  // Cache-buster: a fresh player on each page load and each stream switch, so
  // it shows the current live stream instead of a cached state. It starts at
  // the time the page loaded and goes up by one with each switch.
  const [cacheBuster, setCacheBuster] = useState(() => Date.now());
  const pickStream = (i: number) => {
    if (i === activeIdx) return;
    setActiveIdx(i);
    setCacheBuster((n) => n + 1);
  };

  useEffect(() => {
    let cancelled = false;
    fetch("/api/live-streams")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { streams?: Stream[] } | null) => {
        if (cancelled || !data?.streams?.length) return;
        setStreams(data.streams);
        setActiveIdx((i) => Math.min(i, data.streams!.length - 1));
      })
      .catch(() => {
        /* keep fallback streams */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const active = streams[activeIdx] ?? streams[0];

  const cameraToggle = (
    <div style={{ display: "flex", gap: 3 }}>
      {streams.map((stream, i) => (
        <button
          key={stream.id}
          onClick={() => pickStream(i)}
          style={{
            padding: "1px 6px",
            borderRadius: 3,
            border:
              activeIdx === i
                ? "1px solid var(--color-accent-red)"
                : "1px solid var(--color-border-accent)",
            background:
              activeIdx === i ? "rgba(255,61,61,0.15)" : "transparent",
            color:
              activeIdx === i
                ? "var(--color-accent-red)"
                : "var(--color-text-muted)",
            cursor: "pointer",
            fontSize: 9,
            fontFamily: "inherit",
          }}
        >
          {stream.label}
        </button>
      ))}
    </div>
  );

  return (
    <PanelFrame
      title={t("panels.liveVideo").toUpperCase()}
      icon="🔴"
      accentColor="var(--color-accent-red)"
      headerRight={cameraToggle}
      bodyClassName=""
    >
      <div ref={boxRef} style={{ position: "relative", width: "100%", aspectRatio: "16 / 9" }}>
        {displayed && (
          <iframe
            key={`${active.videoId}-${cacheBuster}`}
            src={`https://www.youtube.com/embed/${active.videoId}?autoplay=1&mute=1&controls=1&rel=0&_=${cacheBuster}`}
            title={`ISS Live — ${active.label}`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              border: "none",
              borderRadius: "0 0 4px 4px",
            }}
          />
        )}
      </div>
    </PanelFrame>
  );
}
