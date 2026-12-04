import { describe, expect, it } from "vitest";
import { GalleryForm, SampleForm, posingChoice, posingMime, readPosingChoice, sportsList } from "@/lib/posing/types";

const ID = "94000000-0000-4000-8000-0000000000a1";

describe("posing samples", () => {
  it("reads a list of sports", () => {
    expect(sportsList(" Baseball, softball ,, BASEBALL,T-Ball ")).toEqual(["Baseball", "softball", "T-Ball"]);
    expect(sportsList("")).toEqual([]);
  });

  it("takes pictures only", () => {
    expect(posingMime("Pose 1.JPG")).toBe("image/jpeg");
    expect(posingMime("pose.webp")).toBe("image/webp");
    expect(posingMime("pose.svg")).toBeNull();
    expect(posingMime("pose.pdf")).toBeNull();
  });

  it("reads the gallery form", () => {
    const ok = GalleryForm.safeParse({ name: " Hockey ", sports: "Ice Hockey, Field Hockey", active: "on" });
    expect(ok.success && ok.data).toEqual({ name: "Hockey", sports: ["Ice Hockey", "Field Hockey"], active: true });
    expect(GalleryForm.safeParse({ name: "  ", sports: "" }).success).toBe(false);
    const off = GalleryForm.safeParse({ name: "Swim", sports: "" });
    expect(off.success && off.data.active).toBe(false);
  });

  it("keeps an empty title or description empty", () => {
    const parsed = SampleForm.safeParse({ title: "  ", description: " Knee down, ball on the hip. " });
    expect(parsed.success && parsed.data).toEqual({ title: null, description: "Knee down, ball on the hip." });
  });

  it("reads the job's choice", () => {
    expect(readPosingChoice("auto")).toEqual({ posing_off: false, posing_gallery_id: null });
    expect(readPosingChoice("none")).toEqual({ posing_off: true, posing_gallery_id: null });
    expect(readPosingChoice(ID)).toEqual({ posing_off: false, posing_gallery_id: ID });
    expect(readPosingChoice("everything")).toBeNull();
  });

  it("shows the job's choice", () => {
    expect(posingChoice({ posing_off: true, posing_gallery_id: ID }, [ID])).toBe("none");
    expect(posingChoice({ posing_off: false, posing_gallery_id: ID }, [ID])).toBe(ID);
    expect(posingChoice({ posing_off: false, posing_gallery_id: ID }, [])).toBe("auto");
    expect(posingChoice({ posing_off: false, posing_gallery_id: null }, [ID])).toBe("auto");
  });
});
