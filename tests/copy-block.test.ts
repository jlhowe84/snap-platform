import { describe, expect, it } from "vitest";
import { couponDays, daysAfter, fieldsUsed, fillBlock, isHtml, longDate, sampleBlock, unknownFields } from "@/lib/production/copy-block";
import { readStepForm, stepRow } from "@/lib/playbooks/steps";

const HTML = `<head>
  <style>
    body { text-align: center; }
    .highlight { color: #d9534f; }
  </style>
</head>
<body>
  <p>Use code <b><span class="highlight">[COUPONCODE]</span></b> to take <b>10% off</b>! This offer expires on [DATE].</p>
</body>`;

const facts = { coupon: "27BSC", expiresOn: "2026-12-13", job: "Tom & Jerry <Fall>", league: "River League" };

describe("copy blocks", () => {
  it("fills the coupon code and the date written out, and leaves the rest alone", () => {
    const f = fillBlock(HTML, facts);
    expect(f.missing).toEqual([]);
    expect(f.html).toBe(true);
    expect(f.text).toContain('<span class="highlight">27BSC</span>');
    expect(f.text).toContain("This offer expires on December 13, 2026.");
    expect(f.text).toContain("body { text-align: center; }");
    expect(f.text).not.toContain("[");
  });

  it("says what is missing and keeps the fill-in in place", () => {
    const f = fillBlock(HTML, { ...facts, coupon: " ", expiresOn: null });
    expect(f.missing).toEqual(["the coupon code", "the coupon's expiry date"]);
    expect(f.text).toContain("[COUPONCODE]");
    expect(f.text).toContain("[DATE]");
  });

  it("asks only for what the block uses", () => {
    expect(fillBlock("Gallery for [LEAGUE] is live.", { ...facts, coupon: null, expiresOn: null }).missing).toEqual([]);
    expect(fieldsUsed("[DATE] then [COUPONCODE]")).toEqual(["[COUPONCODE]", "[DATE]"]);
  });

  it("escapes what it fills into HTML, and not into plain text", () => {
    expect(fillBlock("<p>[JOB]</p>", facts).text).toBe("<p>Tom &amp; Jerry &lt;Fall&gt;</p>");
    expect(fillBlock("Job: [JOB]", facts).text).toBe("Job: Tom & Jerry <Fall>");
    expect(isHtml("10 < 20 and a > b")).toBe(false);
  });

  it("fills a fill-in every time it appears", () => {
    expect(fillBlock("[COUPONCODE] and again [COUPONCODE]", facts).text).toBe("27BSC and again 27BSC");
  });

  it("points out square capitals it does not know", () => {
    expect(unknownFields("Use [COUPON] by [DATE], see [1] and [Note]")).toEqual(["[COUPON]"]);
  });

  it("writes dates out in full and refuses a bad one", () => {
    expect(longDate("2027-01-05")).toBe("January 5, 2027");
    expect(longDate("soon")).toBeNull();
    expect(longDate(null)).toBeNull();
  });

  it("counts the expiry from a day, across a month and a year", () => {
    expect(daysAfter("2026-12-08", 5)).toBe("2026-12-13");
    expect(daysAfter("2026-12-29", 5)).toBe("2027-01-03");
    expect(couponDays(7)).toBe(7);
    expect(couponDays("7")).toBe(5);
    expect(couponDays(0)).toBe(5);
    expect(couponDays(undefined)).toBe(5);
  });

  it("previews with sample details", () => {
    expect(sampleBlock("Use [COUPONCODE] by [DATE]")).toBe("Use RIVER10 by January 15, 2027");
  });
});

describe("a step's copy block in the step form", () => {
  const base = () => {
    const f = new FormData();
    f.set("name", "Go live");
    f.set("when", "after");
    return f;
  };

  it("leaves the block alone when the form did not offer the choice", () => {
    const v = readStepForm(base());
    expect(v.success && "copy_block_id" in stepRow(v.data)).toBe(false);
  });

  it("sets and clears the block when the form offers it", () => {
    const set = base();
    set.set("copy_block_id", "11111111-1111-4111-8111-111111111111");
    const a = readStepForm(set);
    expect(a.success && stepRow(a.data).copy_block_id).toBe("11111111-1111-4111-8111-111111111111");
    const clear = base();
    clear.set("copy_block_id", "");
    const b = readStepForm(clear);
    expect(b.success && stepRow(b.data).copy_block_id).toBeNull();
  });

  it("refuses a block id that is not an id", () => {
    const bad = base();
    bad.set("copy_block_id", "welcome");
    expect(readStepForm(bad).success).toBe(false);
  });
});
