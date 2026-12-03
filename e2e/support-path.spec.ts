import { expect, test } from "@playwright/test";
import { admin } from "./helpers";
import { deliverEmail, sentMail } from "./fake-gmail";

// Spec path 2: an inbound email becomes a reply a person approves and sends.
// The email arrives in the fake Gmail, the desk reads it in, a person writes
// and sends the reply, and test mode delivers it only to the test address.
test.use({ storageState: "e2e/.auth/owner.json" });

test("inbound email to a sent reply, held to the test address", async ({ page }) => {
  await deliverEmail({
    mailbox: "support@e2e.test",
    threadId: "e2e-thread-1",
    from: "Parent Person <parent@family.e2e.test>",
    subject: "Where is my order?",
    body: "Hi, I ordered photos for my son two weeks ago. When will they arrive?\n\nMy order (https://shop.e2e.test/orders/very/long/tracking/link/that/nobody/wants/to/read/1234567890 )",
  });

  await page.goto("/support");
  await page.getByRole("button", { name: "Check for new mail" }).click();
  await expect(page.getByRole("main").getByText("1 new message.")).toBeVisible();
  await page.getByRole("link", { name: /Where is my order\?/ }).first().click();
  await expect(page.getByText("When will they arrive?")).toBeVisible();

  const { data: convo } = await admin().from("support_conversations").select("id, customer_email, status").eq("gmail_thread_id", "e2e-thread-1").single();
  expect(convo?.customer_email).toBe("parent@family.e2e.test");

  const before = (await sentMail()).length;
  await page.getByRole("textbox", { name: "Reply", exact: true }).fill("Hi, thanks for writing. Your order shipped yesterday and should arrive this week.");
  // A written-out link is folded behind its words.
  await expect(page.getByRole("link", { name: "My order", exact: true })).toHaveAttribute("href", /shop\.e2e\.test\/orders/);
  await page.getByRole("button", { name: "Send test", exact: true }).click();
  await expect(page.getByRole("main").getByText(/Test mode is on, so this went only to josh-test@e2e.test/)).toBeVisible();

  const sent = (await sentMail()).slice(before);
  expect(sent).toHaveLength(1);
  expect(sent[0].mailbox).toBe("support@e2e.test");
  expect(sent[0].to).toBe("josh-test@e2e.test");
  expect(sent[0].raw).not.toContain("To: parent@family.e2e.test");
  expect(sent[0].body).toContain("Your order shipped yesterday");

  // Close on its own closes the conversation and sends nothing.
  await page.getByRole("main").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("main").getByText("Conversation closed. Nothing was sent.")).toBeVisible();
  await expect.poll(async () => (await admin().from("support_conversations").select("status").eq("id", convo!.id).single()).data?.status).toBe("closed");
  await expect(page.getByRole("main").getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
  expect((await sentMail()).slice(before)).toHaveLength(1);
  await admin().from("support_conversations").update({ status: "open" }).eq("id", convo!.id);
  await page.reload();

  // Send & close sends the same way and closes the conversation.
  await page.getByRole("textbox", { name: "Reply", exact: true }).fill("One more thing: your tracking number is on its way.");
  if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT, fullPage: true });
  await page.getByRole("button", { name: "Send test & close" }).click();
  await expect(page.getByRole("main").getByText(/The conversation is closed\./)).toBeVisible();
  await expect.poll(async () => (await admin().from("support_conversations").select("status").eq("id", convo!.id).single()).data?.status).toBe("closed");

  // A conversation is attached to a job by hand and then shows on that job.
  await page.getByRole("button", { name: "Attach to a job" }).click();
  await page.getByRole("listbox", { name: "Job" }).selectOption({ index: 0 });
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await expect(page.getByRole("button", { name: "Change job" })).toBeVisible();
  const attached = (await admin().from("support_conversations").select("job_id").eq("id", convo!.id).single()).data?.job_id;
  expect(attached).toBeTruthy();
  const jobPage = await page.context().newPage();
  await jobPage.goto(`/jobs/${attached}`);
  await expect(jobPage.getByRole("link", { name: /Where is my order\?/ })).toBeVisible();
  await jobPage.close();
  await page.getByRole("button", { name: "Change job" }).click();
  await page.getByRole("button", { name: "Remove from job" }).click();
  await expect(page.getByRole("button", { name: "Attach to a job" })).toBeVisible();

  // A note for a teammate, with a task: they are told, the conversation waits on them.
  await page.getByLabel("Add a note for the team").fill("Can you check whether this reprint shipped?");
  await page.locator('select[name="for"]').selectOption({ index: 1 });
  await page.getByLabel("Make this a task for them").check();
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText(/Waiting on .+ to answer a note below\./)).toBeVisible();
  const { data: asked } = await admin().from("tasks").select("id, assignee_id, title").eq("support_conversation_id", convo!.id);
  expect(asked).toHaveLength(1);
  expect(asked![0].title).toBe("Can you check whether this reprint shipped?");
  const { data: told } = await admin().from("notices").select("kind, href").eq("profile_id", asked![0].assignee_id!).eq("href", `/support/${convo!.id}`);
  expect(told).toEqual([{ kind: "task.assigned", href: `/support/${convo!.id}` }]);
  await page.goto("/support?q=Where%20is%20my%20order");
  await expect(page.getByText(/^Waiting on /).first()).toBeVisible();
  await page.goto(`/support/${convo!.id}`);
  await page.getByRole("button", { name: "Mark answered" }).click();
  await expect(page.getByText(/^Answered by /)).toBeVisible();
  await expect(page.getByText(/to answer a note below/)).toHaveCount(0);

  // The server files the conversation; the desk sees the pick and can change it.
  const { data: owner } = await admin().from("support_conversations").select("company_id").eq("id", convo!.id).single();
  const filed = await admin().rpc("support_file_finish", {
    p_company: owner!.company_id, p_conversation: convo!.id, p_category: "Order status", p_sentiment: "upset", p_orders: ["1234567890"],
  });
  expect(filed.error).toBeNull();
  await page.reload();
  await expect(page.getByLabel("About")).toHaveValue("Order status");
  await expect(page.getByText("Picked by AI. Change it if it is wrong.")).toBeVisible();
  await expect(page.getByText("Upset", { exact: true })).toBeVisible();
  // The order number opens the platform's own order page in a new tab.
  const orderLink = page.getByRole("link", { name: "Order 1234567890" });
  await expect(orderLink).toHaveAttribute("href", "/orders/1234567890");
  await expect(orderLink).toHaveAttribute("target", "_blank");
  const orderPage = await page.context().newPage();
  await orderPage.goto("/orders/1234567890");
  await expect(orderPage.getByRole("heading", { name: "Order 1234567890" })).toBeVisible();
  // No Captura account in the test setup, so the page says so instead of failing.
  await expect(orderPage.getByText(/Captura is not connected yet|Captura did not answer/)).toBeVisible();
  await orderPage.close();
  await page.getByLabel("About").selectOption("Refund or cancel");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () => (await admin().from("support_conversations").select("category, category_by").eq("id", convo!.id).single()).data)
    .toEqual({ category: "Refund or cancel", category_by: "person" });
});

test("a drafted offer is approved in the queue and sent to the test address", async ({ page }) => {
  await page.goto("/season?season=Spring%202027");
  await page.getByRole("button", { name: "Add returning leagues" }).click();
  const league = page.locator("article").filter({ hasText: "Test Ridge Baseball" });
  await league.getByRole("button", { name: "Draft the offer email" }).click();
  await expect.poll(async () => (await admin().from("agent_actions").select("id").eq("action_type_key", "offers.send").eq("status", "proposed")).data?.length).toBe(1);

  const before = (await sentMail()).length;
  await page.goto("/queue");
  // Each draft folds open from its one-line summary.
  await page.getByRole("group").filter({ hasText: "Season offer" }).locator("summary").first().click();
  const card = page.locator("form").filter({ has: page.locator('input[name="to"][value="robin@ridge.e2e.test"]') }).first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Approve" }).click();
  await expect.poll(async () => (await sentMail()).length - before).toBe(1);

  const [mail] = (await sentMail()).slice(before);
  expect(mail.to).toBe("josh-test@e2e.test");
  expect(mail.subject).toContain("robin@ridge.e2e.test");
  // The mail reaches the stand-in Gmail before the action row is marked sent, so wait for the row.
  await expect
    .poll(async () => (await admin().from("agent_actions").select("status").eq("action_type_key", "offers.send").single()).data?.status)
    .toBe("sent");
});

test("a new planning email to a job's contact starts a planning conversation, held to the test address", async ({ page }) => {
  const JOB = "e2e00000-0000-4000-8000-0000000000b1";
  const before = (await sentMail()).length;
  await page.goto(`/jobs/${JOB}`);
  await page.getByRole("link", { name: "New email" }).click();
  await expect(page.getByRole("heading", { name: "New email" })).toBeVisible();
  await expect(page.getByRole("checkbox").first()).toBeChecked();
  await page.getByRole("textbox", { name: "Subject" }).fill("Field map for photo day");
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("Hi, could you send the field map before Friday?");
  // Formatted, with a file attached.
  await message.press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Bold" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "field notes.txt", mimeType: "text/plain", buffer: Buffer.from("Gate 3, north lot.") });
  await expect(page.getByText("field notes.txt")).toBeVisible();
  await page.getByRole("button", { name: "Send email" }).click();

  // It lands on the new conversation, kept as a test note.
  await expect(page).toHaveURL(/\/support\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("paragraph").filter({ hasText: /Test email\. It went only to josh-test@e2e\.test/ })).toBeVisible();

  const sent = (await sentMail()).slice(before);
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toBe("josh-test@e2e.test");
  // Both versions of the body go out, with the file around them.
  expect(sent[0].raw).toContain("multipart/mixed");
  expect(sent[0].raw).toContain("multipart/alternative");
  expect(sent[0].raw).toContain(Buffer.from("Hi, could you send the field map before Friday?").toString("base64").slice(0, 40));
  expect(sent[0].raw).toContain('filename="field notes.txt"');
  expect(sent[0].raw).toContain(Buffer.from("Gate 3, north lot.").toString("base64"));
  await expect(page.getByRole("paragraph").filter({ hasText: "Attached: field notes.txt" })).toBeVisible();
  const { data: convo } = await admin().from("support_conversations").select("kind, job_id, gmail_thread_id, status").eq("subject", "Field map for photo day").single();
  expect(convo).toMatchObject({ kind: "planning", job_id: JOB, status: "waiting_customer" });
  // A test send keeps its thread, so the tester's answer can come back to it.
  expect(convo!.gmail_thread_id).toMatch(/^fake-thread-/);
});

test("a marketing sender is blocked, hidden, and stays out when mail is checked again", async ({ page }) => {
  await deliverEmail({
    mailbox: "support@e2e.test",
    threadId: "e2e-thread-promo",
    from: "Growth Team <sales@promo.e2e.test>",
    subject: "Grow your studio 10x",
    body: "Hi there, we help studios like yours get more leads.",
  });
  await page.goto("/support");
  await page.getByRole("button", { name: "Check for new mail" }).click();
  await page.getByRole("link", { name: /Grow your studio 10x/ }).first().click();
  await page.getByRole("button", { name: "Block sender" }).click();
  await page.getByRole("button", { name: /Block everyone at promo\.e2e\.test/ }).click();
  await expect(page.getByRole("heading", { name: "Blocked senders" })).toBeVisible();
  await expect(page.getByText("Everyone at promo.e2e.test")).toBeVisible();

  const { data: hidden } = await admin().from("support_conversations").select("status, blocked_at").eq("gmail_thread_id", "e2e-thread-promo").single();
  expect(hidden?.status).toBe("closed");
  expect(hidden?.blocked_at).not.toBeNull();

  // More mail from the domain is not brought in.
  await deliverEmail({
    mailbox: "support@e2e.test",
    threadId: "e2e-thread-promo-2",
    from: "Other Rep <rep@promo.e2e.test>",
    subject: "Following up on growth",
    body: "Just bumping this.",
  });
  await page.goto("/support");
  await page.getByRole("button", { name: "Check for new mail" }).click();
  await expect(page.getByRole("main").getByText(/No new mail\.|new message/)).toBeVisible();
  const { count } = await admin().from("support_conversations").select("id", { count: "exact", head: true }).eq("gmail_thread_id", "e2e-thread-promo-2");
  expect(count).toBe(0);
  await expect(page.getByRole("link", { name: /Grow your studio 10x/ })).toHaveCount(0);

  // Unblocking brings the conversation back.
  await page.goto("/support/blocked");
  await page.getByRole("button", { name: "Unblock" }).click();
  await expect(page.getByText("No sender is blocked.")).toBeVisible();
  await expect.poll(async () => (await admin().from("support_conversations").select("blocked_at").eq("gmail_thread_id", "e2e-thread-promo").single()).data?.blocked_at).toBeNull();
});

test("a signature is saved, sits under a reply, and a formatted table goes out", async ({ page }) => {
  await page.goto("/support/signature");
  await page.getByRole("textbox", { name: "Signature" }).fill("Josh at SNAP\nhelp@snap.e2e.test");
  await page.getByRole("button", { name: "Save signature" }).click();
  await expect(page.getByRole("main").getByText("Signature saved.")).toBeVisible();

  await deliverEmail({
    mailbox: "support@e2e.test",
    threadId: "e2e-thread-sig",
    from: "Sig Parent <sig@family.e2e.test>",
    subject: "Schedule question",
    body: "What time is U8 Red?",
  });
  await page.goto("/support");
  await page.getByRole("button", { name: "Check for new mail" }).click();
  await page.getByRole("link", { name: /Schedule question/ }).first().click();

  const reply = page.getByRole("textbox", { name: "Reply", exact: true });
  await expect(reply).toContainText("Josh at SNAP");
  // Only a signature is not a message.
  await expect(page.getByRole("button", { name: "Send test", exact: true })).toBeDisabled();

  await reply.click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("Here are the times.");
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await page.getByRole("button", { name: "Add table" }).click();
  await expect(reply.locator("td")).toHaveCount(4);
  await reply.locator("td").first().click();
  await page.keyboard.type("U8 Red");
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "Red text" }).click();
  await page.getByLabel("Text size").selectOption("Large");

  const before = (await sentMail()).length;
  await page.getByRole("button", { name: "Send test", exact: true }).click();
  await expect(page.getByRole("main").getByText(/Test mode is on, so this went only to/)).toBeVisible();
  const sent = (await sentMail()).slice(before);
  expect(sent).toHaveLength(1);
  expect(sent[0].raw).toContain("multipart/alternative");
  const part = sent[0].raw.split(/Content-Type: text\/html[^\n]*\r?\n[^\n]*\r?\n\r?\n/)[1]?.split("--=_")[0] ?? "";
  const raw = Buffer.from(part.replace(/\s/g, ""), "base64").toString("utf8");
  expect(raw).toContain("border-collapse:collapse");
  expect(raw).toMatch(/color:#b91c1c/);
  expect(raw).toMatch(/font-size:18px/);
  expect(raw).toContain("Josh at SNAP");
  // After sending, the box is back to the signature alone.
  await expect(reply).toContainText("Josh at SNAP");
  await expect(reply.locator("td")).toHaveCount(0);
});

test("a portal invite opens prefilled, and each person ticked gets their own email and link", async ({ page, browser }) => {
  const JOB = "e2e00000-0000-4000-8000-0000000000b1";
  const before = (await sentMail()).length;
  const { count: linksBefore } = await admin().from("portal_links").select("id", { count: "exact", head: true }).eq("job_id", JOB);
  await page.goto(`/jobs/${JOB}`);
  await page.getByRole("link", { name: "Email portal invite" }).click();
  await expect(page.getByRole("heading", { name: "Portal invite", exact: true })).toBeVisible();
  // The wording from Settings, Messages is already there, with the two blanks left for sending.
  await expect(page.getByRole("textbox", { name: "Subject" })).toHaveValue(/your photo day portal/);
  const message = page.getByRole("textbox", { name: "Message" });
  await expect(message).toContainText("Hi {contact},");
  await expect(message).toContainText("{portal_link}");
  await expect(page.getByRole("checkbox").first()).toBeChecked();
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("status").filter({ hasText: /went only to the test address/ })).toBeVisible();

  const sent = (await sentMail()).slice(before);
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toBe("josh-test@e2e.test");
  const url = sent[0].body.match(/https?:\/\/\S+\/p\/[A-Za-z0-9_-]{43}/)?.[0];
  expect(url).toBeTruthy();
  expect(sent[0].body).not.toContain("{portal_link}");
  expect(sent[0].body).not.toContain("{contact}");

  // One new link, recorded as a test invite; earlier links are untouched.
  const { data: links } = await admin().from("portal_links").select("emailed_at, emailed_test, revoked_at").eq("job_id", JOB).order("created_at", { ascending: false });
  expect(links).toHaveLength((linksBefore ?? 0) + 1);
  expect(links![0].emailed_at).toBeTruthy();
  expect(links![0].emailed_test).toBe(true);
  expect(links!.every((l) => !l.revoked_at)).toBe(true);

  await page.getByRole("link", { name: "Back to the job" }).click();
  await expect(page.getByText(/Test invite sent/)).toBeVisible();

  // The link in the email works: it signs a fresh browser in to the portal.
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const portal = await visitor.newPage();
  await portal.goto(new URL(url!).pathname);
  await expect(portal).toHaveURL(new RegExp(`/portal/${JOB}`));
  await visitor.close();
});
