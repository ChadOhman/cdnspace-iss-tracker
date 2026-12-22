"use client";

import { useMemo, useState } from "react";
import { useLocale } from "@/context/LocaleContext";
import {
  CHANNEL_CATALOG,
  CHANNEL_GROUPS,
  channelInfo,
  type ChannelGroup,
  type ChannelInfo,
} from "@/lib/telemetry/channel-catalog";
import type { LightstreamerChannel } from "@/lib/types";

const GROUP_LABEL: Record<ChannelGroup, string> = {
  power: "sys.groupPower",
  air: "sys.groupAir",
  thermal: "sys.groupThermal",
  attitude: "sys.groupAttitude",
  comms: "sys.groupComms",
  airlock: "sys.groupAirlock",
  robotics: "sys.groupRobotics",
  russian: "sys.groupRussian",
  computers: "sys.groupComputers",
};

/**
 * A raw channel value, tidied only enough to read: long decimals are trimmed
 * to three places, everything else is shown as NASA sent it.
 */
export function formatReading(raw: string | undefined): string {
  if (raw === undefined) return "—";
  const trimmed = raw.trim();
  if (trimmed === "") return "—";
  if (/^-?\d+\.\d{4,}$/.test(trimmed)) return String(Number(Number(trimmed).toFixed(3)));
  return trimmed;
}

/**
 * Every channel the tracker receives, searchable. Nothing is interpreted
 * here: this is the reference table behind the summaries above it.
 */
export function ReadingsTable({ channels }: { channels: Record<string, LightstreamerChannel> | null }) {
  const { t } = useLocale();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<ChannelGroup | "all">("all");

  // Catalogued channels first, then any the feed sends that the catalog doesn't know.
  const all = useMemo<ChannelInfo[]>(() => {
    if (!channels) return [...CHANNEL_CATALOG];
    const extra = Object.keys(channels)
      .filter((id) => !channelInfo(id))
      .sort()
      .map((id): ChannelInfo => ({ id, label: id, group: "computers" }));
    return [...CHANNEL_CATALOG, ...extra];
  }, [channels]);

  const needle = query.trim().toLowerCase();
  const rows = all.filter(
    (c) =>
      (group === "all" || c.group === group) &&
      (needle === "" || c.label.toLowerCase().includes(needle) || c.id.toLowerCase().includes(needle))
  );

  return (
    <section className="nx-card nx-col" aria-labelledby="nx-every-reading">
      <div className="nx-row-between">
        <div>
          <h2 id="nx-every-reading" className="nx-h2">
            {t("sys.everyReading")}
          </h2>
          <p className="nx-sub nx-lede">{t("sys.everyReadingSub").replace("{count}", String(all.length))}</p>
        </div>
        <div className="nx-filters">
          <input
            type="search"
            className="nx-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("sys.search")}
            aria-label={t("sys.search")}
          />
          <select
            className="nx-input"
            value={group}
            onChange={(e) => setGroup(e.target.value as ChannelGroup | "all")}
            aria-label={t("sys.filterGroup")}
          >
            <option value="all">{t("sys.allGroups")}</option>
            {CHANNEL_GROUPS.map((g) => (
              <option key={g} value={g}>
                {t(GROUP_LABEL[g])}
              </option>
            ))}
          </select>
        </div>
      </div>

      {!channels && <p className="nx-waiting">{t("sys.noReadings")}</p>}

      <div className="nx-table-wrap" tabIndex={0}>
        <table className="nx-table">
          <thead>
            <tr>
              <th scope="col">{t("sys.reading")}</th>
              <th scope="col" className="nx-num-col">
                {t("sys.value")}
              </th>
              <th scope="col" className="nx-wide-only">
                {t("sys.group")}
              </th>
              <th scope="col" className="nx-wide-only">
                {t("sys.channel")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const value = formatReading(channels?.[c.id]?.value);
              return (
                <tr key={c.id}>
                  <th scope="row">{c.label}</th>
                  <td className="nx-num-col nx-mono">
                    {value}
                    {c.unit && value !== "—" && <small> {c.unit}</small>}
                  </td>
                  <td className="nx-wide-only">{t(GROUP_LABEL[c.group])}</td>
                  <td className="nx-wide-only nx-mono nx-dim">{c.id}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="nx-waiting">{t("sys.noMatch")}</p>}
      </div>
      <p className="nx-footnote">
        {t("sys.showing").replace("{shown}", String(rows.length)).replace("{count}", String(all.length))}
      </p>
    </section>
  );
}
