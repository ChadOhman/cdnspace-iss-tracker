"use client";

import type { ReactNode } from "react";
import { useLocale } from "@/context/LocaleContext";
import type { DecodedState, Tone } from "@/lib/telemetry/status-codes";

/** Words spoken alongside a tone, so a judgement never rests on colour alone. */
export const TONE_WORD: Record<Tone, string | null> = {
  ok: "sys.toneOk",
  info: "sys.toneInfo",
  warn: "sys.toneWarn",
  bad: "sys.toneBad",
  none: null,
};

export function CardHeading({ id, title, sub }: { id: string; title: string; sub: string }) {
  return (
    <div>
      <h2 id={id} className="nx-h2">
        {title}
      </h2>
      <p className="nx-sub nx-lede">{sub}</p>
    </div>
  );
}

export function Waiting() {
  const { t } = useLocale();
  return <p className="nx-waiting">{t("sys.waitingCard")}</p>;
}

/**
 * One system's card. Shows the waiting line instead of its body while NASA's
 * feed is not sending data.
 */
export function SystemCard({
  id,
  title,
  sub,
  ready,
  children,
}: {
  id: string;
  title: string;
  sub: string;
  ready: boolean;
  children: ReactNode;
}) {
  return (
    <section className="nx-card nx-col nx-system" aria-labelledby={id}>
      <CardHeading id={id} title={title} sub={sub} />
      {ready ? children : <Waiting />}
    </section>
  );
}

/** A state name in a tinted pill. The tone is also spoken, never colour alone. */
export function StatePill({ state }: { state: DecodedState }) {
  const { t } = useLocale();
  const word = TONE_WORD[state.tone];
  return (
    <span className={`nx-state nx-tone-${state.tone}`}>
      {state.label}
      {word && <span className="nx-sr"> ({t(word)})</span>}
    </span>
  );
}

/** Name on the left, value on the right, optional detail line underneath. */
export function Row({ name, children, detail }: { name: ReactNode; children: ReactNode; detail?: ReactNode }) {
  return (
    <div className="nx-kv">
      <span className="nx-kv-name">{name}</span>
      <span className="nx-kv-value">{children}</span>
      {detail && <span className="nx-kv-detail nx-mono">{detail}</span>}
    </div>
  );
}

/** A titled inset block inside a system card. */
export function Tile({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className="nx-tile">
      <h3 className="nx-label">{title}</h3>
      {note && <span className="nx-sub nx-tile-note">{note}</span>}
      {children}
    </div>
  );
}

/** A plain number with its unit, in the monospace face. */
export function Num({ value, unit }: { value: string; unit?: string }) {
  return (
    <span className="nx-mono">
      {value}
      {unit && <small className="nx-unit"> {unit}</small>}
    </span>
  );
}

/**
 * On / Off as a pill. "On" reads as normal. "Off" carries no judgement unless
 * `offTone` says that off is itself worth noticing (a lost lock, say).
 */
export function OnOff({
  on,
  onLabel,
  offLabel,
  offTone = "none",
}: {
  on: boolean;
  onLabel?: string;
  offLabel?: string;
  offTone?: Tone;
}) {
  const { t } = useLocale();
  return (
    <StatePill
      state={
        on
          ? { label: onLabel ?? t("sys.on"), tone: "ok" }
          : { label: offLabel ?? t("sys.off"), tone: offTone }
      }
    />
  );
}
