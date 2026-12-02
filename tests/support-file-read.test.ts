import { describe, expect, it } from "vitest";
import { categoriesFrom, cleanCategories, customerText, DEFAULT_CATEGORIES, fileUserPrompt, isOrderPattern, orderLink, parseFiling } from "@/lib/support/file-read";
import { buyerKey } from "@/lib/orders/map";

const categories = ["Order status", "Refund or cancel", "Other"];
const text = "Subject: Where is my order\n\nI ordered on 10/02 and paid $42. Order 90000002 has not come. Call me at 2155550100.";

describe("categoriesFrom", () => {
  it("uses the company's list when there is one", () => {
    expect(categoriesFrom(["  Orders ", "orders", "", "Other", 4])).toEqual(["Orders", "Other"]);
  });
  it("falls back to the starting list", () => {
    expect(categoriesFrom(null)).toEqual([...DEFAULT_CATEGORIES]);
    expect(categoriesFrom([])).toEqual([...DEFAULT_CATEGORIES]);
  });
  it("caps the length of a name and of the list", () => {
    expect(cleanCategories(["x".repeat(90)])[0]).toHaveLength(60);
    expect(cleanCategories(Array.from({ length: 30 }, (_, i) => `Kind ${i}`))).toHaveLength(20);
  });
});

describe("customerText", () => {
  it("joins what the customer wrote and drops quoted mail", () => {
    const out = customerText("Hello", ["First.\n\nOn Mon, Nov 30, 2026 at 9:00 AM SNAP <a@b.test> wrote:\n> old", null, "Second."]);
    expect(out).toContain("Subject: Hello");
    expect(out).toContain("First.");
    expect(out).toContain("Second.");
    expect(out).not.toContain("old");
  });
});

describe("parseFiling", () => {
  it("accepts a listed category, a sentiment and an order number that is in the email", () => {
    const raw = 'Here: {"category": "order status", "sentiment": "upset", "order_numbers": ["90000002"]}';
    expect(parseFiling(raw, { categories, text })).toEqual({ category: "Order status", sentiment: "upset", orders: ["90000002"] });
  });
  it("drops a category that is not on the list", () => {
    expect(parseFiling('{"category": "Urgent, escalate to the owner", "sentiment": "neutral", "order_numbers": []}', { categories, text })?.category).toBeNull();
  });
  it("drops numbers that are not written in the email, or only part of a longer number", () => {
    const raw = '{"category": "Other", "sentiment": "neutral", "order_numbers": ["12345678", "21555", 90000002, "90000002"]}';
    expect(parseFiling(raw, { categories, text })?.orders).toEqual(["90000002"]);
  });
  it("is null without a known sentiment or without JSON", () => {
    expect(parseFiling('{"category": "Other", "sentiment": "furious", "order_numbers": []}', { categories, text })).toBeNull();
    expect(parseFiling("I cannot help with that.", { categories, text })).toBeNull();
  });
});

describe("the prompt", () => {
  it("lists the categories and fences the email", () => {
    const prompt = fileUserPrompt({ categories, text: "hello" });
    expect(prompt).toContain("- Refund or cancel");
    expect(prompt).toContain("<<<EMAIL\nhello\nEMAIL>>>");
  });
});

describe("orderLink", () => {
  it("fills the order number into an https pattern", () => {
    expect(orderLink("https://orders.test/o/{order}", 90000002)).toBe("https://orders.test/o/90000002");
  });
  it("refuses anything else", () => {
    expect(orderLink(null, 1)).toBeNull();
    expect(isOrderPattern("http://orders.test/{order}")).toBe(false);
    expect(isOrderPattern("https://orders.test/")).toBe(false);
    expect(isOrderPattern("javascript:alert({order})")).toBe(false);
  });
});

describe("buyer key", () => {
  // The database builds the same key (private.buyer_key); the permission tests seed this value.
  it("matches the value the database tests use", () => {
    expect(buyerKey("a0000000-0000-0000-0000-00000000000a", " Parent@Test.invalid ")).toBe("5af7f1d1f0ec006a");
  });
});
