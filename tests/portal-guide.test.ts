import { describe, expect, it } from "vitest";
import { guideDisplayName, isGuideName } from "@/lib/portal/guide-types";

describe("portal guide", () => {
  it("takes only PDF names", () => {
    expect(isGuideName("Portal Guide.PDF")).toBe(true);
    expect(isGuideName("guide.pdf ")).toBe(true);
    expect(isGuideName("guide.docx")).toBe(false);
    expect(isGuideName("pdf")).toBe(false);
  });

  it("shows the name the file was uploaded with", () => {
    expect(guideDisplayName("3f2b8c1e-0a1b-4c2d-9e8f-123456789abc-Coordinator-portal-guide.pdf")).toBe("Coordinator-portal-guide.pdf");
    expect(guideDisplayName("plain.pdf")).toBe("plain.pdf");
  });
});
