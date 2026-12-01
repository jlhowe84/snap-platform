import { describe, expect, it } from "vitest";
import { logoMime, logoSettledFor, logoShowsInline } from "@/lib/logos/types";

describe("league logo", () => {
  it("decides the type from the extension", () => {
    expect(logoMime("Logo.PNG")).toBe("image/png");
    expect(logoMime("crest.final.jpeg")).toBe("image/jpeg");
    expect(logoMime("logo.svg")).toBe("image/svg+xml");
    expect(logoMime("logo.exe")).toBeNull();
    expect(logoMime("logo")).toBeNull();
  });

  it("shows pictures inline and not PDFs", () => {
    expect(logoShowsInline("image/png")).toBe(true);
    expect(logoShowsInline("application/pdf")).toBe(false);
    expect(logoShowsInline("text/html")).toBe(false);
  });

  it("asks again for each new job", () => {
    const job = "2026-12-01T12:00:00Z";
    expect(logoSettledFor(job, null)).toBe(false);
    expect(logoSettledFor(job, { confirmed_at: null })).toBe(false);
    expect(logoSettledFor(job, { confirmed_at: "2026-03-01T00:00:00Z" })).toBe(false);
    expect(logoSettledFor(job, { confirmed_at: "2026-12-02T00:00:00Z" })).toBe(true);
  });
});
