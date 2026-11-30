// Reads a Notion page (as the Notion API returns it) into the plain values
// the sync works with. Pure, so it can be tested without Notion.

export type NotionPage = { id: string; archived?: boolean; in_trash?: boolean; properties?: Record<string, unknown> };

/** What the sync compares between runs. Dates are "YYYY-MM-DD", times "HH:MM". */
export type Seen = {
  date: string | null;
  start_time: string | null;
  end_time: string | null;
  location_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  status: string | null;
};

export const SEEN_FIELDS = ["date", "start_time", "end_time", "location_name", "address", "city", "state", "zip", "status"] as const;
export type SeenField = (typeof SEEN_FIELDS)[number];

export type NotionJobRow = {
  page_id: string;
  name: string | null;
  job_type: string | null;
  status: string | null;
  date: string | null;
  start_time: string | null;
  end_time: string | null;
  location_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  location_details: string | null;
  inside: string | null;
  alt_indoor: string | null;
  sports: string[];
  expected_teams: number | null;
  expected_subjects: number | null;
  delivery: string | null;
  team_format: string | null;
  sponsors: string | null;
  promo: string | null;
  coupon: string | null;
  planning_stage: string | null;
  production_stage: string | null;
  captura_id: number | null;
  shop_url: string | null;
  account_page_id: string | null;
  contact_page_ids: string[];
  seen: Seen;
};

/** A Notion id or page address as 32 lower-case hex characters. */
export function notionId(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = /([0-9a-fA-F]{32})(?![0-9a-fA-F])/.exec(value.replace(/-/g, ""));
  return m ? m[1].toLowerCase() : null;
}

type Prop = { type?: string } & Record<string, unknown>;

function prop(page: NotionPage, name: string): Prop | null {
  const p = page.properties?.[name];
  return p && typeof p === "object" ? (p as Prop) : null;
}

function plain(parts: unknown): string | null {
  if (!Array.isArray(parts)) return null;
  const text = parts.map((x) => (x && typeof x === "object" ? String((x as { plain_text?: unknown }).plain_text ?? "") : "")).join("").trim();
  return text || null;
}

/** A property's value as text, whatever kind of column it is. */
export function text(page: NotionPage, name: string): string | null {
  const p = prop(page, name);
  if (!p) return null;
  switch (p.type) {
    case "title":
      return plain(p.title);
    case "rich_text":
      return plain(p.rich_text);
    case "select":
    case "status": {
      const v = p[p.type] as { name?: unknown } | null;
      return v && typeof v.name === "string" && v.name.trim() ? v.name.trim() : null;
    }
    case "url":
    case "email":
    case "phone_number": {
      const v = p[p.type];
      return typeof v === "string" && v.trim() ? v.trim() : null;
    }
    case "number":
      return typeof p.number === "number" ? String(p.number) : null;
    default:
      return null;
  }
}

export function list(page: NotionPage, name: string): string[] {
  const p = prop(page, name);
  if (!p || p.type !== "multi_select" || !Array.isArray(p.multi_select)) return [];
  return p.multi_select.map((x) => String((x as { name?: unknown })?.name ?? "").trim()).filter(Boolean);
}

export function number(page: NotionPage, name: string): number | null {
  const p = prop(page, name);
  return p && p.type === "number" && typeof p.number === "number" && Number.isFinite(p.number) ? p.number : null;
}

export function relation(page: NotionPage, name: string): string[] {
  const p = prop(page, name);
  if (!p || p.type !== "relation" || !Array.isArray(p.relation)) return [];
  return p.relation.map((x) => notionId(String((x as { id?: unknown })?.id ?? ""))).filter((x): x is string => !!x);
}

/** The name of the page: its title column, whatever that column is called. */
export function title(page: NotionPage): string | null {
  for (const p of Object.values(page.properties ?? {})) {
    if (p && typeof p === "object" && (p as Prop).type === "title") return plain((p as Prop).title);
  }
  return null;
}

/** A Notion date or date and time as the calendar day and clock time in a time zone. */
export function localParts(value: string | null | undefined, timeZone: string): { date: string | null; time: string | null } {
  if (!value) return { date: null, time: null };
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return { date: value, time: null };
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return { date: null, time: null };
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

/** "5:00 PM", "5 pm", "17:30" as "17:00"; anything else is no time. */
export function parseClock(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = /(\d{1,2})(?::(\d{2}))?\s*([AaPp])?\.?\s*[Mm]?/.exec(value);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  if (m[3]) {
    if (m[3].toLowerCase() === "p" && h < 12) h += 12;
    if (m[3].toLowerCase() === "a" && h === 12) h = 0;
  }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** One row of the Notion Jobs database. */
export function jobRow(page: NotionPage, timeZone: string): NotionJobRow | null {
  const page_id = notionId(page.id);
  if (!page_id) return null;
  const dateProp = prop(page, "Date");
  const range = dateProp?.type === "date" ? (dateProp.date as { start?: string | null; end?: string | null } | null) : null;
  const start = localParts(range?.start, timeZone);
  const end = localParts(range?.end, timeZone);
  const start_time = start.time ?? parseClock(text(page, "Start Time"));
  const end_time = start.time ? end.time : null;
  const status = text(page, "Status");
  const row = {
    page_id,
    name: text(page, "Name") ?? title(page),
    job_type: text(page, "Job Type"),
    status,
    date: start.date,
    start_time,
    end_time,
    location_name: text(page, "Location Name"),
    address: text(page, "Location Address"),
    city: text(page, "Location City"),
    state: text(page, "Location State"),
    zip: text(page, "Location Zip"),
    location_details: text(page, "Location Details"),
    inside: text(page, "Outside / Inside"),
    alt_indoor: text(page, "Alt Indoor Location Name"),
    sports: list(page, "Sport"),
    expected_teams: number(page, "Approx # of teams"),
    expected_subjects: number(page, "Roster Subjects"),
    delivery: text(page, "Delivery Method"),
    team_format: text(page, "Team Format"),
    sponsors: text(page, "Sponsors"),
    promo: text(page, "Promo"),
    coupon: text(page, "Coupon"),
    planning_stage: text(page, "Current Planning Stage"),
    production_stage: text(page, "Current Production Stage"),
    captura_id: number(page, "Captura Job ID"),
    shop_url: text(page, "Online Shop URL"),
    account_page_id: relation(page, "Account")[0] ?? null,
    contact_page_ids: [...new Set([...relation(page, "Contacts"), ...relation(page, "Contacts 1")])],
  };
  return {
    ...row,
    seen: {
      date: row.date,
      start_time: row.start_time,
      end_time: row.end_time,
      location_name: row.location_name,
      address: row.address,
      city: row.city,
      state: row.state,
      zip: row.zip,
      status: row.status,
    },
  };
}

/** A page of the Accounts database as a league. */
export function accountRow(page: NotionPage) {
  return {
    notion_page_id: notionId(page.id),
    name: text(page, "Name") ?? title(page) ?? "(no name in Notion)",
    relationship: text(page, "Relationship"),
    sports: list(page, "Sports"),
    seasons: list(page, "Season"),
    website: text(page, "Website"),
    email: text(page, "Email"),
    phone: text(page, "Phone Number"),
    address: text(page, "League Address"),
  };
}

/** A page of the Contacts database as a contact. */
export function contactRow(page: NotionPage) {
  return {
    notion_page_id: notionId(page.id),
    full_name: text(page, "Name") ?? title(page) ?? "(no name in Notion)",
    email: text(page, "Email"),
    phone: text(page, "Phone"),
    role_title: text(page, "Role"),
  };
}
