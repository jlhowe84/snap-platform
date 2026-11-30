import { describe, expect, it } from "vitest";
import { basePay, defaultPeriod, mileagePay, payCsv, payTotals, type PayLine } from "@/lib/staffing/pay";

const line = (over: Partial<PayLine>): PayLine => ({
  crew_member_id: "a",
  full_name: "Ann",
  work_date: "2027-04-17",
  position: "photographer",
  description: "League A",
  rate: 100,
  unit: "shift",
  hours: null,
  base: 100,
  miles: 0,
  mileage: 0,
  adjustment: 0,
  total: 100,
  status: "pending",
  note: null,
  ...over,
});

describe("payTotals", () => {
  it("adds up per person to the cent, highest first", () => {
    const totals = payTotals([
      line({ base: 0.1, total: 0.1 }),
      line({ base: 0.2, total: 0.2 }),
      line({ crew_member_id: "b", full_name: "Bo", base: 80, miles: 12.5, mileage: 7.25, adjustment: -5, total: 82.25, rate: null }),
    ]);
    expect(totals[0]).toMatchObject({ full_name: "Bo", total: 82.25, miles: 12.5, unpriced: 1 });
    expect(totals[1]).toMatchObject({ full_name: "Ann", lines: 2, base: 0.3, total: 0.3 });
  });
});

describe("payCsv", () => {
  it("writes lines then totals, quoting and defusing formulas", () => {
    const csv = payCsv([line({ description: '=HYPERLINK("x")', note: "late, 10 min" }), line({ adjustment: -5, total: 95 })]);
    const rows = csv.trim().split("\r\n");
    expect(rows[0]).toMatch(/^Name,Date,Job/);
    expect(rows[1]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(rows[1]).toContain('"late, 10 min"');
    expect(rows[2]).toContain("-5.00");
    expect(rows.at(-1)).toContain("195.00");
  });
});

describe("defaultPeriod", () => {
  it("ends yesterday and spans the period", () => {
    expect(defaultPeriod("2027-03-01", 14)).toEqual({ from: "2027-02-15", to: "2027-02-28" });
    expect(defaultPeriod("2027-01-01", 1)).toEqual({ from: "2026-12-31", to: "2026-12-31" });
  });
});

describe("pay matches StaffMate", () => {
  // StaffMate's payroll report for 11/17 to 11/28/2026, with names removed:
  // shift minutes, rate, StaffMate's shift pay and its mileage amount.
  const report: [person: string, minutes: number, rate: number, shiftPay: number, mileage: number][] = [
    ["A", 180, 35, 105, 100], ["A", 180, 35, 105, 100],
    ["B", 230, 18, 68.94, 50],
    ["C", 230, 20, 76.6, 20], ["C", 150, 20, 50, 10],
    ["D", 195, 20, 65, 22.78], ["D", 270, 25, 112.5, 26.8],
    ["E", 230, 20, 76.6, 65], ["E", 195, 20, 65, 50], ["E", 150, 20, 50, 60],
    ["F", 150, 20, 50, 10],
    ["G", 210, 35, 122.5, 100],
    ["H", 195, 20.3, 65.98, 13.4],
  ];

  it("prices every shift to the cent", () => {
    for (const [, minutes, rate, shiftPay] of report) {
      const hours = Math.round((minutes / 60) * 100) / 100;
      expect(basePay(rate, "hour", hours)).toBe(shiftPay);
    }
  });

  it("reaches StaffMate's grand total of $1,641.10", () => {
    const lines: PayLine[] = report.map(([p, minutes, rate, , mileage], i) => {
      const hours = Math.round((minutes / 60) * 100) / 100;
      const base = basePay(rate, "hour", hours);
      const m = mileagePay(0, mileage, 67);
      return { crew_member_id: p, full_name: p, work_date: `2026-11-${17 + (i % 10)}`, position: null, description: null, rate, unit: "hour", hours, base, miles: 0, mileage: m, adjustment: 0, total: Math.round((base + m) * 100) / 100, status: "pending", note: null };
    });
    const totals = payTotals(lines);
    expect(totals.reduce((s, t) => s + Math.round(t.total * 100), 0) / 100).toBe(1641.1);
    expect(totals.find((t) => t.crew_member_id === "E")?.total).toBe(366.6);
    expect(totals.find((t) => t.crew_member_id === "D")?.total).toBe(227.08);
  });

  it("does not use the exact time, which StaffMate does not", () => {
    expect(basePay(18, "hour", 230 / 60)).toBe(68.94);
    expect(Math.round(18 * (230 / 60) * 100) / 100).toBe(69);
  });

  it("pays mileage per mile when there is no flat amount", () => {
    expect(mileagePay(34, null, 67)).toBe(22.78);
    expect(mileagePay(34, 0, 67)).toBe(0);
    expect(basePay(100, "shift", null)).toBe(100);
    expect(basePay(null, "hour", 3)).toBe(0);
  });
});
