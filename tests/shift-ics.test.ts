import { describe, expect, it } from "vitest";
import { instantIn, shiftIcs, type CalendarShift } from "@/lib/staffing/ics";

const shift: CalendarShift = {
  shift_id: "11111111-1111-4111-8111-111111111111",
  position: "poser",
  station: 1,
  start_time: "16:00:00",
  end_time: "20:00:00",
  notes: "Park behind the gym; use door 4",
  date: "2026-12-09",
  location_name: "Example High School",
  address: "1 Main St",
  city: "Sampletown",
  state: "NJ",
  job_name: "Example Youth Wrestling",
};
const opts = { timeZone: "America/New_York", company: "Example Co", dayUrl: "https://app.example.com/field/abc", host: "app.example.com", now: new Date("2026-12-01T12:00:00Z") };

describe("instantIn", () => {
  it("turns company wall time into the right instant in winter and summer", () => {
    expect(instantIn("America/New_York", "2026-12-09", "16:00:00").toISOString()).toBe("2026-12-09T21:00:00.000Z");
    expect(instantIn("America/New_York", "2027-06-12", "07:30:00").toISOString()).toBe("2027-06-12T11:30:00.000Z");
  });
  it("is right on the days the clocks change", () => {
    expect(instantIn("America/New_York", "2027-03-14", "09:00:00").toISOString()).toBe("2027-03-14T13:00:00.000Z");
    expect(instantIn("America/New_York", "2027-11-07", "09:00:00").toISOString()).toBe("2027-11-07T14:00:00.000Z");
  });
});

describe("shiftIcs", () => {
  it("makes a timed event with place, role and the day page link", () => {
    const ics = shiftIcs(shift, opts);
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("DTSTART:20261209T210000Z");
    expect(unfolded).toContain("DTEND:20261210T010000Z");
    expect(unfolded).toContain("SUMMARY:Example Youth Wrestling (Poser)");
    expect(unfolded).toContain("LOCATION:Example High School\\, 1 Main St\\, Sampletown\\, NJ");
    expect(unfolded).toContain("DESCRIPTION:Poser\\, station 1\\nPark behind the gym\; use door 4\\nCrew\\, kits\\, schedule and contact: https://app.example.com/field/abc");
    expect(unfolded).toContain("UID:shift-11111111-1111-4111-8111-111111111111@app.example.com");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
  it("keeps every line within 75 bytes", () => {
    const ics = shiftIcs({ ...shift, notes: "é".repeat(120) }, opts);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
  it("makes an all-day event when a time is missing", () => {
    const ics = shiftIcs({ ...shift, end_time: null }, opts);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261209");
    expect(ics).toContain("DTEND;VALUE=DATE:20261210");
  });
  it("leaves out the place when there is none", () => {
    const ics = shiftIcs({ ...shift, location_name: null, address: null, city: null, state: null }, opts);
    expect(ics).not.toContain("LOCATION");
  });
});
