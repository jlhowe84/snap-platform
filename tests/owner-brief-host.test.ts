import { describe, expect, it } from "vitest";
import {
  HOST_PERSONAS, HOST_RESULT_LIMIT, HOST_TOOL_NAME, hostBriefResult, hostPrompt, hostRefusal, hostTokenRequest, isHostPersona, spokenText, withoutLinks,
} from "@/lib/brief/host";

describe("the brief host", () => {
  it("asks Nuance for a voice-only call with one read-only tool", () => {
    const req = hostTokenRequest("sonia", "u_abc");
    expect(req.personality?.persona_id).toBe("sonia");
    expect(req.personality?.system_prompt).toContain("You are Sonia");
    expect(req.end_user_id).toBe("u_abc");
    expect(req.interface_setup?.video?.input?.camera).toBe(false);
    const d = req.interface_setup?.delegation;
    expect(d?.type).toBe("responses");
    if (d?.type === "responses") expect(d.responses.tools?.map((t) => t.name)).toEqual([HOST_TOOL_NAME]);
  });

  it("keeps the prompt the same for every day and company, so it is reviewed once", () => {
    for (const p of HOST_PERSONAS) {
      const prompt = hostPrompt(p.name);
      expect(prompt).toBe(hostPrompt(p.name));
      expect(prompt).not.toMatch(/\d{4}-\d{2}-\d{2}|\$\d/);
      expect(prompt.length).toBeLessThan(3000);
    }
    expect(isHostPersona("mira")).toBe(true);
    expect(isHostPersona("emma")).toBe(false);
  });

  it("turns the written brief into words to be spoken", () => {
    const body = "## Needs you\n\n- **Two drafts** wait in the [queue](/queue).\n1. Orders are *up 12%*.\n\nThat is all.";
    expect(spokenText(body)).toBe("Needs you\nTwo drafts wait in the queue.\nOrders are up 12%.\nThat is all.");
  });

  it("hands over the brief and its figures without page links", () => {
    const facts = { support: { open: 3, link: "/support", longestWaiting: [{ subject: "Late order", link: "/support/1" }] }, link: "/owner" };
    expect(withoutLinks(facts)).toEqual({ support: { open: 3, longestWaiting: [{ subject: "Late order" }] } });
    const out = hostBriefResult({ brief_date: "2026-12-10", headline: "A calm Thursday", body: "See [Orders](/orders).", facts });
    expect(out).toEqual({ date: "2026-12-10", headline: "A calm Thursday", brief: "See Orders.", figures: { support: { open: 3, longestWaiting: [{ subject: "Late order" }] } } });
    expect(hostBriefResult(null)).toMatchObject({ none: true });
  });

  it("drops the figures before it would overrun one tool result", () => {
    const big = { rows: Array.from({ length: 2000 }, (_, i) => ({ job: `League ${i}`, note: "x".repeat(20) })) };
    const out = hostBriefResult({ brief_date: "2026-12-10", headline: "Busy", body: "Short.", facts: big });
    expect("figures" in out).toBe(false);
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(HOST_RESULT_LIMIT);
    const long = hostBriefResult({ brief_date: "2026-12-10", headline: "Busy", body: "word ".repeat(10_000), facts: {} });
    expect(JSON.stringify(long).length).toBeLessThanOrEqual(HOST_RESULT_LIMIT);
  });

  it("explains a refusal in plain words", () => {
    expect(hostRefusal(401, null)).toContain("NUANCE_API_KEY");
    expect(hostRefusal(429, "credits_spent")).toContain("credits");
    expect(hostRefusal(429, "capacity_unavailable")).toContain("no room");
    expect(hostRefusal(500, null)).toContain("Try again");
  });
});
