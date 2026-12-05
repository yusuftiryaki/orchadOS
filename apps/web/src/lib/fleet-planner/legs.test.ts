import { describe, expect, it } from "vitest";
import { fleetPlannerText as T } from "@/lib/i18n/messages/fleet-planner";
import {
  legStrip,
  nightStationOf,
  relocationActions,
  relocationReasonText,
  relocationStatusText,
  type PlanLeg,
} from "./legs";

const leg = (over: Partial<PlanLeg>): PlanLeg => ({
  id: `l${over.seq ?? 1}`,
  robotId: "r1",
  day: "2026-12-06",
  seq: 1,
  kind: "transit",
  status: "committed",
  stationId: null,
  assignmentId: null,
  relocationId: null,
  startAt: "2026-12-06T04:00:00Z",
  endAt: "2026-12-06T04:20:00Z",
  ...over,
});

const names = {
  stations: new Map([
    ["s-home", "Ev"],
    ["s-north", "Kuzey"],
  ]),
  jobs: new Map([["a1", "H-2026-000001"]]),
};

describe("leg strip", () => {
  const legs = [
    leg({ seq: 3, kind: "work", assignmentId: "a1", startAt: "2026-12-06T04:50:00Z" }),
    leg({ seq: 1 }),
    leg({ seq: 2, kind: "charge", stationId: "s-north" }),
    leg({ seq: 4, kind: "transit", stationId: "s-home", status: "failed" }),
    leg({ seq: 5, kind: "night", stationId: "s-home", relocationId: "x" }),
    leg({ seq: 1, robotId: "r2" }),
    leg({ seq: 1, day: "2026-12-07" }),
  ];

  it("lays one robot day out in order with the job, the stations and the night", () => {
    const pieces = legStrip(legs, "r1", "2026-12-06", names);
    expect(pieces.map((p) => p.label)).toEqual([
      T.legs.kind.transit,
      `${T.legs.kind.charge} · Kuzey`,
      "H-2026-000001",
      `${T.legs.kind.transit} · Ev`,
      T.legs.night("Ev"),
    ]);
    expect(pieces.map((p) => p.kind)).toEqual(["transit", "charge", "work", "transit", "night"]);
    expect(pieces[3].status).toBe("failed");
    expect(pieces[4].relocation).toBe(true);
    // Hours in Turkey's time in the title.
    expect(pieces[0].title).toContain("07:00–07:20");
  });

  it("names the night station", () => {
    expect(nightStationOf(legs, "r1", "2026-12-06")).toBe("s-home");
    expect(nightStationOf(legs, "r2", "2026-12-06")).toBeNull();
  });
});

describe("relocations", () => {
  it("reads the planner's reason as one sentence", () => {
    const text = relocationReasonText(
      {
        origin: "planner",
        toStationId: "s-north",
        reason: {
          u_min_target: 840,
          robot_utilization: 0.1,
          path_km: 4.2,
          charge_stops: 1,
          est_days: 2,
        },
      },
      "MARABA-3",
      names.stations,
    );
    expect(text).toBe(
      "Kuzey istasyonunda 14 saatlik iş karşılanmıyor; MARABA-3 robotunun önümüzdeki 7 günlük doluluğu %10; yol 4,2 km, 1 şarj durağı. Tahminen 2 günlük iş.",
    );
    expect(
      relocationReasonText(
        { origin: "ops", toStationId: "s-north", reason: {} },
        "M",
        names.stations,
      ),
    ).toBe(T.relocations.byOps);
  });

  it("offers the decision only on a proposal and the vehicle move on open or failed ones", () => {
    expect(relocationActions({ status: "proposed" })).toEqual({ decide: true, vehicle: true });
    expect(relocationActions({ status: "approved" })).toEqual({ decide: false, vehicle: true });
    expect(relocationActions({ status: "failed" })).toEqual({ decide: false, vehicle: true });
    expect(relocationActions({ status: "done" })).toEqual({ decide: false, vehicle: false });
  });

  it("says how and when", () => {
    expect(relocationStatusText({ status: "approved", mode: "self", plannedDay: null })).toBe(
      `${T.relocations.status.approved}, ${T.relocations.mode.self}, ${T.relocations.noDay}`,
    );
  });
});
