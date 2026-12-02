import { describe, expect, it } from "vitest";
import { supportHref, supportKind } from "@/lib/support/labels";

describe("the two support desks", () => {
  it("opens the desk asked for, else the one used last, else customer support", () => {
    expect(supportKind("planning", "customer")).toBe("planning");
    expect(supportKind(undefined, "planning")).toBe("planning");
    expect(supportKind("nonsense", "planning")).toBe("planning");
    expect(supportKind(undefined, "nonsense")).toBe("customer");
    expect(supportKind(undefined)).toBe("customer");
  });

  it("builds list addresses that keep the desk", () => {
    expect(supportHref("planning")).toBe("/support?kind=planning");
    expect(supportHref("customer", "closed")).toBe("/support?kind=customer&view=closed");
  });
});
