import { describe, expect, it } from "vitest";
import { evidenceKind, tickedOn } from "@/lib/production/evidence";

describe("production evidence", () => {
  it("reads only the known rules", () => {
    expect(evidenceKind({ kind: "import_done" })).toBe("import_done");
    expect(evidenceKind({ kind: "nas_copy_done" })).toBe("nas_copy_done");
    expect(evidenceKind({ kind: "other" })).toBeNull();
    expect(evidenceKind(null)).toBeNull();
    expect(evidenceKind("import_done")).toBeNull();
    expect(evidenceKind([{ kind: "import_done" }])).toBeNull();
  });

  it("says what a step was ticked on", () => {
    expect(tickedOn({ kind: "import_done", images: 1102, parts: 2 })).toBe("1,102 images from 2 cards in PHOTO IMPORT");
    expect(tickedOn({ kind: "import_done", images: 1, parts: 0 })).toBe("1 image in PHOTO IMPORT");
    expect(tickedOn({ kind: "import_done" })).toBe("The iMac helper saw the import finished");
    expect(tickedOn({ kind: "nas_copy_done", images: 940 })).toBe("940 images on the NAS, matching the import");
    expect(tickedOn({ kind: "nas_copy_done", images: "many" })).toBe("The iMac helper saw the copy on the NAS");
    expect(tickedOn({ note: "by hand" })).toBeNull();
    expect(tickedOn(null)).toBeNull();
  });
});
