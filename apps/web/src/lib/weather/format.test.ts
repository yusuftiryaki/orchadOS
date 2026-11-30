import { describe, expect, it } from "vitest";
import { addDays, inWindow, periodDays, windowSegments } from "./dates";
import {
  dayMonth,
  dayMonthAblative,
  formatChillHours,
  formatMm,
  formatTemp,
  possessive,
  possessiveGenitive,
  roundRatio,
} from "./format";
import { visitDay, weatherPeriod } from "./period";

describe("weather number forms", () => {
  it("temperatures: whole degrees, one decimal between −3 and +3, minus sign", () => {
    expect(formatTemp(-1.5)).toBe("−1,5");
    expect(formatTemp(6.2)).toBe("6");
    expect(formatTemp(-7.2)).toBe("−7");
    expect(formatTemp(40.3)).toBe("40");
    expect(formatTemp(0.04)).toBe("0,0");
    expect(formatTemp(-0.04)).toBe("0,0");
    expect(formatTemp(2.96)).toBe("3");
    expect(formatTemp(-2.94)).toBe("−2,9");
    expect(formatTemp(2)).toBe("2,0");
    expect(formatTemp(-15.6)).toBe("−16");
  });

  it("chill hours to 10 with a thousands dot, precipitation to 1 mm, ratios to 5", () => {
    expect(formatChillHours(1423)).toBe("1.420");
    expect(formatChillHours(858)).toBe("860");
    expect(formatMm(52.4)).toBe("52");
    expect(formatMm(1204.6)).toBe("1.205");
    expect(roundRatio(94.8)).toBe(95);
    expect(roundRatio(102.4)).toBe(100);
    expect(roundRatio(77.5)).toBe(80);
  });

  it("days and months", () => {
    expect(dayMonth("2026-04-06")).toBe("6 Nisan");
    expect(dayMonthAblative("2025-10-01")).toBe("1 Ekim'den");
    expect(dayMonthAblative("2025-11-01")).toBe("1 Kasım'dan");
    expect(dayMonthAblative("2026-01-01")).toBe("1 Ocak'tan");
    expect(dayMonthAblative("2026-09-01")).toBe("1 Eylül'den");
  });

  it("suffixes after numbers", () => {
    expect(possessive(75)).toBe("i");
    expect(possessive(80)).toBe("i");
    expect(possessive(90)).toBe("ı");
    expect(possessive(20)).toBe("si");
    expect(possessive(60)).toBe("ı");
    expect(possessive(130)).toBe("u");
    expect(possessive(100)).toBe("ü");
    expect(possessive(6)).toBe("sı");
    expect(possessive(3)).toBe("ü");
    expect(possessiveGenitive(40)).toBe("ının");
    expect(possessiveGenitive(2)).toBe("sinin");
    expect(possessiveGenitive(10)).toBe("unun");
    expect(possessiveGenitive(6)).toBe("sının");
    expect(possessiveGenitive(0)).toBe("ının");
    expect(possessiveGenitive(1000)).toBe("inin");
    expect(possessiveGenitive(54)).toBe("ünün");
  });
});

describe("weather dates", () => {
  it("adds days across 29 February", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("windows, also wrapping the new year", () => {
    const late = { from: "03-15", to: "05-15" };
    expect(inWindow("2026-05-15", late)).toBe(true);
    expect(inWindow("2026-05-16", late)).toBe(false);
    const winter = { from: "11-01", to: "03-14" };
    expect(inWindow("2026-01-05", winter)).toBe(true);
    expect(inWindow("2026-10-31", winter)).toBe(false);
    expect(windowSegments({ from: "2025-12-01", to: "2026-04-10" }, winter)).toEqual([
      { from: "2025-12-01", to: "2026-03-14" },
    ]);
    expect(windowSegments({ from: "2026-04-01", to: "2027-04-01" }, late)).toEqual([
      { from: "2026-04-01", to: "2026-05-15" },
      { from: "2027-03-15", to: "2027-04-01" },
    ]);
  });
});

describe("weather period of a visit", () => {
  it("visit day in Turkey: started_at, else the planned day", () => {
    expect(visitDay("2026-10-01T22:30:00Z")).toBe("2026-10-02");
    expect(visitDay("2026-04-29T06:30:00Z")).toBe("2026-04-29");
    expect(visitDay("2026-04-29")).toBe("2026-04-29");
    expect(visitDay("2026-04-29T00:00:00Z")).toBe("2026-04-29");
  });

  it("from the day after the previous visit to this visit: 27 Mart – 29 Nisan is 33 days", () => {
    const p = weatherPeriod("2026-04-29", "2026-03-27");
    expect(p).toEqual({ from: "2026-03-28", to: "2026-04-29" });
    expect(periodDays(p)).toBe(33);
    expect(periodDays(weatherPeriod("2026-07-09", "2026-04-28"))).toBe(72);
    expect(periodDays(weatherPeriod("2026-01-16", "2025-10-14"))).toBe(94);
  });

  it("first visit: the 90 days ending on the visit day, also over 29 February", () => {
    const p = weatherPeriod("2028-03-01", null);
    expect(p).toEqual({ from: "2027-12-03", to: "2028-03-01" });
    expect(periodDays(p)).toBe(90);
    expect(periodDays(weatherPeriod("2026-04-29", null, 60))).toBe(60);
    // A previous visit on the same day counts as none.
    expect(weatherPeriod("2026-04-29", "2026-04-29")).toEqual(weatherPeriod("2026-04-29", null));
  });
});
