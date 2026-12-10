import { describe, expect, it } from "vitest";
import {
  HOST_PERSONAS, HOST_RESULT_LIMIT, HOST_TOOL_NAME, hostBriefResult, hostPrompt, hostRefusal, hostTokenRequest, isHostPersona, spokenText, withoutLinks,
} from "@/lib/brief/host";
import { HOST_LOOKUP_NAMES, HOST_LOOKUP_TOOLS, HOST_MAX_DAYS, hostRange, runHostLookup, shiftDate, withoutPhones } from "@/lib/brief/host-lookups";

describe("the brief host", () => {
  it("asks Nuance for a voice-only call with read-only tools", () => {
    const req = hostTokenRequest("sonia", "u_abc");
    expect(req.personality?.persona_id).toBe("sonia");
    expect(req.personality?.system_prompt).toContain("You are Sonia");
    expect(req.end_user_id).toBe("u_abc");
    expect(req.interface_setup?.video?.input?.camera).toBe(false);
    const d = req.interface_setup?.delegation;
    expect(d?.type).toBe("responses");
    if (d?.type === "responses") {
      expect(d.responses.tools?.map((t) => t.name)).toEqual([HOST_TOOL_NAME, ...HOST_LOOKUP_NAMES]);
      // Nuance runs at most 16 tools and drops the rest without failing.
      expect(d.responses.tools!.length).toBeLessThanOrEqual(16);
    }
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

  it("offers only lookups, with names and schemas Nuance accepts", () => {
    expect(HOST_LOOKUP_NAMES).toEqual(["find_jobs", "get_job", "calendar", "production_status", "makeups", "staffing"]);
    for (const t of HOST_LOOKUP_TOOLS) {
      expect(t.name).toMatch(/^[a-z_]{1,64}$/);
      expect(t.name).not.toMatch(/^(set|save|send|book|delete|update|create|approve|cancel)/);
      expect(t.description!.length).toBeLessThanOrEqual(2000);
      expect((t.parameters as { type: string }).type).toBe("object");
    }
  });

  it("keeps a lookup to a sensible stretch of days", () => {
    expect(shiftDate("2026-12-30", 3)).toBe("2027-01-02");
    expect(hostRange({}, "2026-12-10")).toEqual({ from: "2026-12-10", to: "2026-12-24" });
    expect(hostRange({ date_from: "2027-03-01", date_to: "2027-03-07" }, "2026-12-10")).toEqual({ from: "2027-03-01", to: "2027-03-07" });
    expect(hostRange({ date_from: "2027-03-08", date_to: "2027-03-01" }, "2026-12-10").to).toBe("2027-03-08");
    expect(hostRange({ date_from: "2026-01-01", date_to: "2030-01-01" }, "2026-12-10").to).toBe(shiftDate("2026-01-01", HOST_MAX_DAYS));
  });

  it("never lets a phone number out, and leaves dates, times and money alone", () => {
    expect(withoutPhones('{"note":"call 215-555-0142 or (215) 555-0142 or 2155550142"}')).not.toMatch(/555/);
    const plain = '{"date":"2026-12-10","start":"09:30","gross":"$4,210","players":1250,"id":"3f0c2a1e-7b1d-4c58-9a51-0d2f6f1b2c3d"}';
    expect(withoutPhones(plain)).toBe(plain);
  });

  it("turns unknown lookups and bad input into something the host can say, without touching the database", async () => {
    const ctx = { supabase: null as never, today: "2026-12-10" };
    expect(await runHostLookup("delete_everything", {}, ctx)).toHaveProperty("error");
    expect(await runHostLookup("get_job", { job_id: "not-an-id" }, ctx)).toHaveProperty("error");
    expect(await runHostLookup("calendar", { date_from: "next week" }, ctx)).toHaveProperty("error");
  });
});
