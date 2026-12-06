"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Facts } from "@/components/ui/facts";
import { localTime } from "@/lib/fleet-planner/view";
import { formatNumber } from "@/lib/i18n";
import { fleetMapText as F } from "@/lib/i18n/messages/fleet-map";
import type { FleetStation } from "@/lib/robots/fleet";
import type { StationSummary } from "@/lib/robots/fleet-view";
import styles from "./fleet.module.css";

const P = F.stationPanel;

// The selected station (station network spec §9): kind, charge places,
// chemical storage, then its robots now (docked, on their way here), its
// planned stops, the robots whose home it is and those relocating to it.
// A robot's name selects the robot. Links to the plan and the station page
// for ops of the station's org.
export function FleetStationPanel({
  station,
  summary,
  canManage,
  onSelectRobot,
  onClose,
}: {
  station: FleetStation;
  summary: StationSummary;
  // Ops of the station's org: the plan and station page links.
  canManage: boolean;
  onSelectRobot: (robotId: string) => void;
  onClose: () => void;
}) {
  const kind = station.kind ?? "charge";
  const robot = (robotId: string, name: string) => (
    <button
      type="button"
      className={styles.inlineLink}
      data-robot-id={robotId}
      onClick={() => onSelectRobot(robotId)}
    >
      {name}
    </button>
  );
  const org = station.orgId ? `?org=${encodeURIComponent(station.orgId)}` : "";

  return (
    <section
      className={styles.panel}
      data-testid="fleet-station-panel"
      data-station-id={station.id}
      aria-labelledby="fleet-station-title"
    >
      <header className={styles.panelHeader}>
        <h2 id="fleet-station-title" className={styles.panelTitle}>
          {station.name}
        </h2>
        <Button size="sm" variant="secondary" onClick={onClose}>
          {P.close}
        </Button>
      </header>
      <span className={styles.tags}>
        <Badge tone="info">{F.stations.kind[kind]}</Badge>
        {summary.full && (
          <Badge tone="warning" testId="fleet-station-full">
            {F.stations.full}
          </Badge>
        )}
      </span>
      <Facts
        rows={[
          [
            P.slots,
            <span key="slots" data-testid="fleet-station-slots">
              {P.slotsValue(formatNumber(summary.docked.length), formatNumber(station.chargeSlots))}
            </span>,
          ],
          ...(kind === "depot"
            ? ([[P.storage, station.chemicalStorage ? P.storageYes : P.storageNo]] as [
                string,
                ReactNode,
              ][])
            : []),
        ]}
      />

      <Group title={P.docked(formatNumber(summary.docked.length))} testId="fleet-station-docked">
        {summary.docked.length === 0 ? (
          <p className={styles.hint}>{P.dockedNone}</p>
        ) : (
          <ul className={styles.plainList}>
            {summary.docked.map((d) => (
              <li key={d.robotId}>
                {robot(d.robotId, d.name)}{" "}
                <span className={styles.hint}>
                  {[
                    d.charging ? P.charging : P.waiting,
                    d.battery != null ? F.robots.battery(formatNumber(d.battery)) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Group>

      {summary.coming.length > 0 && (
        <Group title={P.coming(formatNumber(summary.coming.length))} testId="fleet-station-coming">
          <ul className={styles.plainList}>
            {summary.coming.map((c) => (
              <li key={c.robotId}>
                {robot(c.robotId, c.name)}{" "}
                <span className={styles.hint}>
                  {!c.transit
                    ? P.comingAfterWork
                    : c.leftM == null
                      ? P.comingTransitUnknown
                      : P.comingTransit(formatNumber(c.leftM / 1000, 1))}
                </span>
              </li>
            ))}
          </ul>
        </Group>
      )}

      {summary.legs.length > 0 && (
        <Group title={P.legs(formatNumber(summary.legs.length))} testId="fleet-station-legs">
          <ul className={styles.plainList}>
            {summary.legs.map((l) => (
              <li key={l.id} data-leg-kind={l.kind}>
                <span className={styles.time}>
                  {localTime(l.startAt)}–{localTime(l.endAt)}
                </span>{" "}
                {l.name ? robot(l.robotId, l.name) : null}{" "}
                <span className={styles.hint}>{P.legKind[l.kind]}</span>
              </li>
            ))}
          </ul>
        </Group>
      )}

      {summary.home.length > 0 && (
        <Group title={P.home(formatNumber(summary.home.length))} testId="fleet-station-home">
          <ul className={styles.plainList}>
            {summary.home.map((h) => (
              <li key={h.robotId}>
                {robot(h.robotId, h.name)}{" "}
                <span className={styles.hint}>{h.here ? P.homeHere : P.homeAway}</span>
              </li>
            ))}
          </ul>
        </Group>
      )}

      {summary.relocating.length > 0 && (
        <Group
          title={P.relocating(formatNumber(summary.relocating.length))}
          testId="fleet-station-relocating"
        >
          <ul className={styles.plainList}>
            {summary.relocating.map((r) => (
              <li key={r.robotId}>
                {robot(r.robotId, r.name)}{" "}
                <span className={styles.hint}>{F.relocation.status[r.status]}</span>
              </li>
            ))}
          </ul>
        </Group>
      )}

      {canManage && (
        <p className={styles.links}>
          <Link href={`/operasyon/plan${org}`} className={styles.link}>
            {P.planLink}
          </Link>
          {station.chemicalStorage && (
            <Link href={`/operasyon/istasyon${org}`} className={styles.link}>
              {P.stockLink}
            </Link>
          )}
        </p>
      )}
    </section>
  );
}

function Group({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.group} data-testid={testId}>
      <h3 className={styles.groupTitle}>{title}</h3>
      {children}
    </div>
  );
}
