import { describe, expect, it } from "vitest";
import {
  buildCategoryReportData,
  formatReportPlainText,
  formatReportText,
} from "./report";
import type { CategoryDataset } from "./types";

describe("report helpers", () => {
  it("returns null when category has no valid entries", () => {
    const empty: CategoryDataset = {
      name: "Gas",
      entries: [],
    };
    expect(buildCategoryReportData("Home", empty)).toBeNull();
  });

  it("builds report data with delta, forecast, and year growth", () => {
    const ds: CategoryDataset = {
      name: "Gas",
      entries: [
        { date: "2025-04-01", value: 100 },
        { date: "2025-04-10", value: 150 },
      ],
    };
    const data = buildCategoryReportData("Home", ds);
    expect(data).not.toBeNull();
    expect(data?.latestDate).toBe("2025-04-10");
    expect(data?.latestValue).toBe(150);
    expect(data?.delta).toBe(50);
    expect(data?.currentMonthConsumption).toBe(50);
    expect(data?.forecastMonthTotal).toBe(150);
    expect(data?.yearGrowth).toBe(50);
  });

  it("counts consumption since January 1 when readings span New Year", () => {
    const data = buildCategoryReportData("Home", {
      name: "Electricity",
      entries: [
        { date: "2025-12-31", value: 4500 },
        { date: "2026-01-02", value: 4507 },
      ],
    });
    expect(data?.currentMonthConsumption).toBe(3.5);
    expect(data?.yearGrowth).toBe(3.5);
  });

  it("escapes HTML in formatted report text and strips tags for plain text", () => {
    const html = formatReportText({
      pageTitle: "<script>alert(1)</script>",
      categoryName: "Gas & Heat",
      latestDate: "2025-04-10",
      latestValue: 150,
      delta: 50,
    });
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Gas &amp; Heat");
    expect(html).not.toContain("<script>");

    const plain = formatReportPlainText({
      pageTitle: "Home",
      categoryName: "Gas",
      latestDate: "2025-04-10",
      latestValue: 150,
    });
    expect(plain).not.toContain("<b>");
    expect(plain).toContain("Home — Gas");
  });
});
