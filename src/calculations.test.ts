import { describe, expect, it } from "vitest";
import {
  addSyntheticDec31ForClosedYears,
  allocateByMonth,
  daysBetweenUTC,
  findDateAtLevel,
  fmtYMD,
  getActiveMonthForecast,
  getEffectiveEntries,
  getSupplierSummaries,
  groupEntriesByYear,
  interpolateValueAt,
  mmddFromRefDate,
  toUTCDate,
  yyyymm,
} from "./calculations";
import type { ReadingEntry } from "./types";

describe("date helpers", () => {
  it("parses and formats UTC dates deterministically", () => {
    const d = toUTCDate("2025-03-07");
    expect(d.toISOString()).toBe("2025-03-07T00:00:00.000Z");
    expect(yyyymm(d)).toBe("2025-03");
    expect(fmtYMD(2025, 3, 7)).toBe("2025-03-07");
    expect(mmddFromRefDate(d)).toBe("03-07");
  });

  it("computes days between UTC dates including leap February", () => {
    expect(
      daysBetweenUTC(toUTCDate("2024-02-01"), toUTCDate("2024-03-01")),
    ).toBe(29);
    expect(
      daysBetweenUTC(toUTCDate("2025-02-01"), toUTCDate("2025-03-01")),
    ).toBe(28);
  });
});

describe("groupEntriesByYear", () => {
  it("groups readings by four-digit year prefix", () => {
    const entries: ReadingEntry[] = [
      { date: "2024-12-01", value: 100 },
      { date: "2025-01-01", value: 130 },
      { date: "2025-02-01", value: 160 },
    ];
    const groups = groupEntriesByYear(entries);
    expect(Object.keys(groups)).toEqual(["2024", "2025"]);
    expect(groups["2024"]).toHaveLength(1);
    expect(groups["2025"]).toHaveLength(2);
  });
});

describe("allocateByMonth", () => {
  it("pro-rates consumption across month and year boundaries", () => {
    const totals: Record<string, number> = {};
    // 2024-12-22 to 2025-01-11 = 20 days (10 days in Dec, 10 days in Jan)
    allocateByMonth(
      toUTCDate("2024-12-22"),
      toUTCDate("2025-01-11"),
      200,
      totals,
    );
    expect(totals["2024-12"]).toBeCloseTo(100, 6);
    expect(totals["2025-01"]).toBeCloseTo(100, 6);
  });

  it("accumulates into existing totals and ignores zero/negative spans", () => {
    const totals: Record<string, number> = { "2025-04": 50 };
    allocateByMonth(
      toUTCDate("2025-04-01"),
      toUTCDate("2025-04-11"),
      100,
      totals,
    );
    allocateByMonth(
      toUTCDate("2025-04-11"),
      toUTCDate("2025-04-11"),
      999,
      totals,
    );
    allocateByMonth(
      toUTCDate("2025-04-15"),
      toUTCDate("2025-04-10"),
      999,
      totals,
    );
    expect(totals["2025-04"]).toBeCloseTo(150, 6);
  });
});

describe("interpolateValueAt", () => {
  it("linearly interpolates between two readings", () => {
    const left: ReadingEntry = { date: "2025-01-01", value: 100 };
    const right: ReadingEntry = { date: "2025-01-11", value: 200 };
    expect(
      interpolateValueAt(toUTCDate("2025-01-06"), left, right),
    ).toBeCloseTo(150, 6);
  });

  it("returns left value when span is invalid or target is before left", () => {
    const left: ReadingEntry = { date: "2025-01-10", value: 120 };
    const right: ReadingEntry = { date: "2025-01-10", value: 150 };
    expect(interpolateValueAt(toUTCDate("2025-01-10"), left, right)).toBe(120);
    expect(
      interpolateValueAt(toUTCDate("2025-01-01"), left, {
        date: "2025-01-20",
        value: 200,
      }),
    ).toBe(120);
  });
});

describe("getActiveMonthForecast", () => {
  it("forecasts full month from a direct reading on the 1st", () => {
    const forecast = getActiveMonthForecast([
      { date: "2025-04-01", value: 100 },
      { date: "2025-04-10", value: 150 },
    ]);
    expect(forecast).not.toBeNull();
    expect(forecast?.monthDays).toBe(30);
    expect(forecast?.elapsedDays).toBe(10);
    expect(forecast?.valueAtMonthStart).toBe(100);
    expect(forecast?.predictedMonth).toBeCloseTo(150, 6);
    expect(forecast?.predictedEndValue).toBeCloseTo(250, 6);
  });

  it("interpolates month-start value when no reading exists on the 1st", () => {
    // 2025-03-27 (100) to 2025-04-06 (200): 10 days, 2025-04-01 is halfway -> 150
    const forecast = getActiveMonthForecast([
      { date: "2025-03-27", value: 100 },
      { date: "2025-04-06", value: 200 },
    ]);
    expect(forecast).not.toBeNull();
    expect(forecast?.valueAtMonthStart).toBeCloseTo(150, 6);
    expect(forecast?.elapsedDays).toBe(6);
    expect(forecast?.predictedMonth).toBeCloseTo((50 / 6) * 30, 6);
  });

  it("returns null for empty, closed month, or non-positive consumption", () => {
    expect(getActiveMonthForecast([])).toBeNull();
    expect(
      getActiveMonthForecast([
        { date: "2025-04-01", value: 100 },
        { date: "2025-04-30", value: 200 },
      ]),
    ).toBeNull();
    expect(
      getActiveMonthForecast([
        { date: "2025-04-01", value: 100 },
        { date: "2025-04-10", value: 100 },
      ]),
    ).toBeNull();
  });
});

describe("findDateAtLevel", () => {
  it("interpolates crossing date and returns null if level is never reached", () => {
    const points = [
      { x: toUTCDate("2025-01-01"), y: 0 },
      { x: toUTCDate("2025-01-11"), y: 100 },
    ];
    expect(findDateAtLevel(points, 50)?.toISOString()).toBe(
      "2025-01-06T00:00:00.000Z",
    );
    expect(findDateAtLevel(points, 0)?.toISOString()).toBe(
      "2025-01-01T00:00:00.000Z",
    );
    expect(findDateAtLevel(points, 150)).toBeNull();
    expect(findDateAtLevel([], 50)).toBeNull();
  });
});

describe("addSyntheticDec31ForClosedYears", () => {
  it("adds interpolated Dec 31 entry for closed year without one", () => {
    const groups: Record<string, ReadingEntry[]> = {
      "2024": [{ date: "2024-12-26", value: 100 }],
      "2025": [{ date: "2025-01-05", value: 200 }],
    };
    addSyntheticDec31ForClosedYears(groups, ["2024", "2025"]);
    expect(groups["2024"]).toHaveLength(2);
    expect(groups["2024"][1].date).toBe("2024-12-31");
    expect(groups["2024"][1].value).toBeCloseTo(150, 6);
  });

  it("does not duplicate an existing Dec 31 entry", () => {
    const groups: Record<string, ReadingEntry[]> = {
      "2024": [{ date: "2024-12-31", value: 155 }],
      "2025": [{ date: "2025-01-05", value: 200 }],
    };
    addSyntheticDec31ForClosedYears(groups, ["2024", "2025"]);
    expect(groups["2024"]).toHaveLength(1);
    expect(groups["2024"][0].value).toBe(155);
  });
});

describe("supplier helpers", () => {
  it("carries supplier forward and falls back to Default Supplier", () => {
    const effective = getEffectiveEntries([
      { date: "2025-02-01", value: 200 },
      { date: "2025-01-01", value: 100, supplier: "Alpha" },
      { date: "2025-03-01", value: 300, supplier: "Beta" },
    ]);
    expect(effective.map((e) => e.effectiveSupplier)).toEqual([
      "Alpha",
      "Alpha",
      "Beta",
    ]);

    const noSupplier = getEffectiveEntries([{ date: "2025-01-01", value: 50 }]);
    expect(noSupplier[0].effectiveSupplier).toBe("Default Supplier");
  });

  it("splits supplier periods and computes consumption per block", () => {
    const summaries = getSupplierSummaries([
      { date: "2025-01-01", value: 100, supplier: "Alpha" },
      { date: "2025-02-01", value: 160 },
      { date: "2025-03-01", value: 200, supplier: "Beta" },
      { date: "2025-04-01", value: 250 },
    ]);
    expect(summaries).toHaveLength(2);
    expect(summaries[0]).toMatchObject({
      supplier: "Alpha",
      startDate: "2025-01-01",
      endDate: "2025-02-01",
      totalConsumption: 60,
    });
    expect(summaries[1]).toMatchObject({
      supplier: "Beta",
      startDate: "2025-03-01",
      endDate: "2025-04-01",
      totalConsumption: 50,
    });
  });
});
