// Every email the platform writes, in one place: what it is, when it goes,
// the fill-in fields it may use and the wording a company starts from. A
// company's own wording is a settings row per message (see settingKeyOf);
// Settings, Messages edits it. Pure: no network and no database, so a page
// can preview a message exactly as the server will write it.
//
// A new email is added here first, then written with renderMessage. A test
// fails when an email's starting text uses a field its entry does not list.

export type MessageGroup = "parents" | "coordinators" | "crew" | "crew_texts" | "office";

export const GROUP_LABEL: Record<MessageGroup, string> = {
  parents: "Parents",
  coordinators: "League coordinators",
  crew: "Crew",
  crew_texts: "Crew texts",
  office: "The office",
};

export type MessageField = {
  name: string;
  what: string;
  sample: string;
  /** The message is no use without it (a link to act on), so a save without it is refused. */
  required?: boolean;
  /** Text messages only: the longest this field gets, in characters, for the length check. */
  max?: number;
};

export type MessageDef = {
  key: string;
  group: MessageGroup;
  label: string;
  /** When it goes out, in a sentence. */
  when: string;
  /**
   * "auto" goes on its own; "queue" waits for a person to approve it, and they can reword that one copy;
   * "compose" is the wording a person starts from when they press a button to write the email themselves.
   */
  sends: "auto" | "queue" | "compose";
  fields: MessageField[];
  subject: string;
  body: string;
  /** Set only where a message already had a settings row before this catalog existed. */
  settingKey?: string;
  /**
   * "text" is a text message to crew: it has no subject, and its body is the
   * middle of the text (lib/messages/texts.ts adds the opening and the ending).
   */
  channel?: "text";
};

export type Template = { subject: string; body: string };
/** Settings values by setting key, as loaded for one company. */
export type SavedMessages = Record<string, unknown>;

const para = (...p: string[]) => p.join("\n\n");

const f = {
  company: { name: "company", what: "Your company's name", sample: "Photo Co" },
  parent: { name: "parent", what: "The parent's first name, or \"there\"", sample: "Dana" },
  player: { name: "player", what: "The player's name", sample: "Ben Example" },
  kind: { name: "kind", what: "\"makeup\" or \"retake\"", sample: "makeup" },
  Kind: { name: "Kind", what: "\"Makeup\" or \"Retake\", with a capital", sample: "Makeup" },
  when: { name: "when", what: "The session's day and time", sample: "Mon, Mar 1, 2027 at 10:20 AM" },
  place: { name: "place", what: "Where sessions happen, from Settings, Makeups", sample: "Our studio, 1 Main St" },
  details: { name: "details", what: "What to bring or know, from Settings, Makeups", sample: "Please bring the full uniform." },
  contact: { name: "contact", what: "The coordinator's first name, or \"there\"", sample: "Pat" },
  league: { name: "league", what: "The league's name", sample: "River League" },
  photo_day: { name: "photo_day", what: "The photo day's date", sample: "Sat, Apr 17, 2027" },
  due: { name: "due", what: "The day the planning items are due", sample: "Sat, Mar 27, 2027" },
  todo: { name: "todo", what: "The list of what is still missing, one per line", sample: "- Upload your roster\n- Build your photo day schedule" },
  portal_link: { name: "portal_link", what: "The coordinator's own portal link, made when the email is sent", sample: "https://example.com/p/your-link", required: true },
  deadline_note: {
    name: "deadline_note",
    what: "A sentence naming the last day a roster and schedule can be taken, when there is one",
    sample: "The last day we can take a roster and schedule is Wed, Apr 7, 2027. After that we may need to move your photo day.",
  },
  link_expires: { name: "link_expires", what: "The last day the portal link works", sample: "Wed, Feb 10, 2027" },
  guides: { name: "guides", what: "The coordinator guides attached, such as \"a short portal guide and a planning guide\". Empty when none is on file, and its paragraph is then left out", sample: "a short portal guide and a planning guide" },
} satisfies Record<string, MessageField>;

/** How each kind of message goes out, for the Messages page. */
export const SENDS_LABEL: Record<MessageDef["sends"], { pill: string; note: string }> = {
  auto: { pill: "Sends on its own", note: "It goes out without waiting for approval." },
  queue: { pill: "Approval queue", note: "It waits in the approval queue, where a person can still reword that one copy before it goes." },
  compose: { pill: "Written by a person", note: "It opens in the New email page, where a person can reword that one copy and then sends it." },
};

const cancelLink: MessageField = { name: "link", what: "The parent's own link to cancel", sample: "https://example.com/help/photo-co/makeup/b/your-link", required: true };
const listLink: MessageField = { name: "link", what: "The bookings page for that day", sample: "https://example.com/production/makeups?date=2027-03-01" };

export const MESSAGES: MessageDef[] = [
  {
    key: "makeup.confirmation",
    group: "parents",
    label: "Makeup or retake booked",
    when: "Right after a parent books a session, or the office books one for them.",
    sends: "auto",
    fields: [f.parent, f.player, f.kind, f.Kind, f.when, f.place, f.details, cancelLink, f.company],
    subject: "{Kind} session booked for {player}: {when}",
    body: para(
      "Hi {parent},",
      "{player} is booked for a {kind} session on {when}.",
      "Where: {place}",
      "{details}",
      "If you can no longer make it, cancel here any time before the session starts:\n{link}",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "makeup.reminder",
    group: "parents",
    label: "Makeup or retake reminder",
    when: "The morning before the session.",
    sends: "auto",
    fields: [f.parent, f.player, f.kind, f.Kind, f.when, { name: "time", what: "The session's time", sample: "10:20 AM" }, f.place, f.details, cancelLink, f.company],
    subject: "Reminder: {player}'s {kind} session is tomorrow at {time}",
    body: para(
      "Hi {parent},",
      "A reminder that {player} has a {kind} session tomorrow, {when}.",
      "Where: {place}",
      "{details}",
      "If you can no longer make it, please cancel here so the time opens up for another family:\n{link}",
      "See you then,\n{company}",
    ),
  },
  {
    key: "makeup.moved",
    group: "parents",
    label: "Makeup or retake moved",
    when: "When the office moves a session to a new time and chooses to email the parent.",
    sends: "auto",
    fields: [f.parent, f.player, f.kind, f.Kind, f.when, f.place, f.details, cancelLink, f.company],
    subject: "New time for {player}'s {kind} session: {when}",
    body: para(
      "Hi {parent},",
      "The {kind} session for {player} has a new time: {when}.",
      "Where: {place}",
      "{details}",
      "If the new time does not work, cancel here any time before the session starts and book another:\n{link}",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "makeup.cancelled",
    group: "parents",
    label: "Makeup or retake cancelled",
    when: "When the office cancels a session and chooses to email the parent.",
    sends: "auto",
    fields: [f.parent, f.player, f.kind, f.Kind, f.when, { name: "link", what: "The booking page, to pick another time", sample: "https://example.com/help/photo-co/makeup" }, f.company],
    subject: "{Kind} session cancelled for {player}",
    body: para("Hi {parent},", "The {kind} session for {player} on {when} has been cancelled.", "You can book another time here:\n{link}", "Thank you,\n{company}"),
  },
  {
    key: "prepay.makeup_offer",
    settingKey: "prepay.makeup_offer",
    group: "parents",
    label: "Makeup offer for a preorder with no photos",
    when: "When the office drafts an offer from the prepay orders with no photos list.",
    sends: "queue",
    fields: [
      f.parent,
      f.player,
      { name: "league", what: "The league's name, or \"your league\"", sample: "River League" },
      { name: "order", what: "The order number", sample: "60000001" },
      { name: "booking", what: "The booking page with this order filled in", sample: "https://example.com/help/photo-co/makeup?order=60000001" },
      f.company,
    ],
    subject: "Your {company} preorder for {player}",
    body: para(
      "Hi {parent},",
      "Thank you for your preorder. We are sorry we missed {player} on photo day for {league}, so we have no photos to go with order {order}.",
      "We would love to make it right with a makeup session. Reply to this email and we will set up a time that works for you.",
      "If a makeup session will not work, reply and let us know, and we will refund your order.",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "offers.send",
    group: "coordinators",
    label: "Season offer",
    when: "When the office sends offers from the Season board.",
    sends: "queue",
    fields: [
      f.contact,
      f.league,
      { name: "season", what: "The season being planned", sample: "Spring 2027" },
      { name: "last_season", what: "A sentence naming last season's photo day, when there was one", sample: "Last season your photo day was Sat, Apr 18, 2026." },
      f.company,
    ],
    subject: "{league}: your {season} photo day",
    body: para(
      "Hi {contact},",
      "We are planning {season} and would love to photograph {league} again. {last_season}",
      "Reply with the date you would like, or a couple of options, and we will hold it for you while you confirm.",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "holds.remind",
    group: "coordinators",
    label: "Hold reminder",
    when: "Before a held date releases.",
    sends: "queue",
    fields: [
      f.contact,
      f.league,
      f.photo_day,
      { name: "hold_date", what: "The day the hold releases, short", sample: "Dec 9, 2026" },
      { name: "hold_day", what: "The day the hold releases, with the weekday", sample: "Wed, Dec 9, 2026" },
      f.portal_link,
      f.company,
    ],
    subject: "{league}: your held date releases {hold_date}",
    body: para(
      "Hi {contact},",
      "We are holding {photo_day} for {league}. The hold releases on {hold_day} so the date can go to the next league waiting.",
      "To keep it, sign the photo day agreement here: {portal_link}",
      "If you need a few more days, reply and let us know.",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "agreement.signed_copy",
    group: "coordinators",
    label: "Signed agreement copy",
    when: "Right after a coordinator signs the photo day agreement. The signed PDF is attached.",
    sends: "auto",
    fields: [f.contact, f.league, f.photo_day, { name: "signed_on", what: "The day it was signed", sample: "Thu, Nov 19, 2026" }, f.portal_link, f.company],
    subject: "Your signed photo day agreement: {league}",
    body: para(
      "Hi {contact},",
      "Thank you for signing the photo day agreement for {league} on {signed_on}. Your date is confirmed: {photo_day}.",
      "A copy of what you signed is attached for your records.",
      "Your next steps (planning form, rosters and schedule) are in your photo day portal: {portal_link}",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "portal.invite",
    group: "coordinators",
    label: "Portal invite",
    when: "When someone presses Email portal invite on a job. Each person picked gets their own email and their own link.",
    sends: "compose",
    fields: [f.contact, f.league, f.photo_day, f.portal_link, f.link_expires, f.guides, f.company],
    subject: "{league}: your photo day portal",
    body: para(
      "Hi {contact},",
      "We are getting ready for photo day with {league} on {photo_day}, and we have set up a portal for you. It is one page where you can take care of everything we need from the league:",
      "- Sign the photo day agreement\n- Fill in the planning form\n- Upload your rosters\n- Build your photo day schedule",
      "Here is your link:\n{portal_link}",
      "There is no account to create and no password. The link is yours alone, so please do not forward it. If someone else at the league needs access, reply and we will send them their own. It works until {link_expires}, and you can come back to it as often as you like.",
      "To help you get started, we have attached {guides}. Each one takes just a few minutes to read.",
      "If you have any questions, just reply to this email.",
    ),
  },
  {
    key: "proofs.send",
    group: "coordinators",
    label: "Team composite proof",
    when: "When someone presses Send proof on a job's Teams board. It goes to the one address typed there, with that person's own link.",
    sends: "auto",
    fields: [
      f.contact,
      f.league,
      { name: "teams", what: "The team or teams in the proof", sample: "U10 Blue and U8 Green" },
      { name: "note", what: "What the sender typed to go with the proof. Its paragraph is left out when they typed nothing", sample: "Could you check the spelling of the names on the back row?" },
      { name: "proof_link", what: "The person's own link to the proof, made when the email is sent", sample: "https://example.com/proof/your-link", required: true },
      { name: "link_expires", what: "The last day the link works", sample: "Tue, Dec 22, 2026" },
      { name: "sender", what: "The first name of the person sending it", sample: "Alex" },
      f.company,
    ],
    subject: "{league}: team photo proof to check",
    body: para(
      "Hi {contact},",
      "Before we print, we would like you to look over the team photo for {teams}.",
      "{note}",
      "Open the proof here: {proof_link}",
      "You can leave a note on anything that needs fixing, then press Approve or Request changes. The proof is marked so it cannot be used as the finished photo, and the link works until {link_expires}. Please do not forward it.",
      "Thank you,\n{sender}\n{company}",
    ),
  },
  {
    key: "portal.invite_reminder",
    group: "coordinators",
    label: "Portal invite reminder",
    when: "When someone presses Send a reminder for a portal invite that has not been opened.",
    sends: "compose",
    fields: [f.contact, f.league, f.photo_day, f.portal_link, f.link_expires, f.guides, f.company],
    subject: "{league}: a reminder about your photo day portal",
    body: para(
      "Hi {contact},",
      "A quick reminder that your photo day portal for {league} is ready. Photo day is {photo_day}, and the portal is where you sign the agreement, fill in the planning form, upload rosters and build your schedule.",
      "Here is a fresh link:\n{portal_link}",
      "We have attached {guides} again in case they help.",
      "It is yours alone and works until {link_expires}. If the portal is not working for you, or it would be easier to go over things by phone, reply and let us know.",
    ),
  },
  {
    key: "chase.request",
    group: "coordinators",
    label: "Planning request",
    when: "The first ask for the agreement, planning form, roster and schedule.",
    sends: "queue",
    fields: [f.contact, f.league, f.photo_day, f.due, f.todo, f.portal_link, f.company],
    subject: "{league}: getting ready for photo day on {photo_day}",
    body: para(
      "Hi {contact},",
      "Photo day for {league} is {photo_day}. To have everything ready, we need the following by {due}:",
      "{todo}",
      "Everything is in one place: {portal_link}",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "chase.reminder",
    group: "coordinators",
    label: "Planning reminder",
    when: "When planning items are still missing after the first ask.",
    sends: "queue",
    fields: [f.contact, f.league, f.photo_day, f.due, f.todo, f.portal_link, f.company],
    subject: "{league}: still needed for photo day",
    body: para(
      "Hi {contact},",
      "A quick reminder for photo day on {photo_day}. We still need:",
      "{todo}",
      "These are due by {due}. Everything is in one place: {portal_link}",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "chase.due_soon",
    group: "coordinators",
    label: "Planning items due in one week",
    when: "One week before the planning items are due.",
    sends: "queue",
    fields: [f.contact, f.league, f.photo_day, f.due, f.todo, f.deadline_note, f.portal_link, f.company],
    subject: "{league}: due in one week",
    body: para(
      "Hi {contact},",
      "Photo day is {photo_day}, and the items below are due in one week, by {due}:",
      "{todo}",
      "{deadline_note}",
      "Everything is in one place: {portal_link}",
      "We will also give you a call this week in case it is easier to sort out by phone.",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "chase.at_risk",
    group: "coordinators",
    label: "Photo day at risk",
    when: "When planning items are past due and the date is in danger.",
    sends: "queue",
    fields: [f.contact, f.league, f.photo_day, f.due, f.todo, f.deadline_note, f.portal_link, f.company],
    subject: "{league}: your photo day on {photo_day} is at risk",
    body: para(
      "Hi {contact},",
      "Photo day for {league} is {photo_day}, and we are still missing:",
      "{todo}",
      "Without these we cannot prepare your teams and schedule in time. Please send them today, or reply so we can talk through options.",
      "{deadline_note}",
      "Everything is in one place: {portal_link}",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "dates.reschedule",
    group: "coordinators",
    label: "Photo day moved",
    when: "When a photo day moves to a new date and the office chooses to tell the league.",
    sends: "queue",
    fields: [
      f.contact,
      f.league,
      { name: "old_date", what: "The date it was", sample: "Sat, May 4, 2030" },
      { name: "new_date", what: "The new date", sample: "Sat, May 11, 2030" },
      f.portal_link,
      f.company,
    ],
    subject: "{league}: your photo day has moved to {new_date}",
    body: para(
      "Hi {contact},",
      "Your photo day for {league} has moved from {old_date} to {new_date}.",
      "Everything you have already sent us stays as it is. Please check that your schedule still works on the new date.",
      "Everything is in one place: {portal_link}",
      "If the new date does not work for your league, reply and we will sort it out.",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "dates.postpone",
    group: "coordinators",
    label: "Photo day postponed",
    when: "When a photo day is postponed with no new date yet.",
    sends: "queue",
    fields: [f.contact, f.league, { name: "old_date", what: "The date it was", sample: "Sat, May 4, 2030" }, f.company],
    subject: "{league}: your photo day on {old_date} is postponed",
    body: para(
      "Hi {contact},",
      "Your photo day for {league} on {old_date} is postponed.",
      "We will be in touch with the new date. Everything you have already sent us stays as it is.",
      "If you have questions, reply to this email.",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "dates.cancel",
    group: "coordinators",
    label: "Photo day cancelled",
    when: "When a photo day is cancelled.",
    sends: "queue",
    fields: [f.contact, f.league, { name: "old_date", what: "The date it was", sample: "Sat, May 4, 2030" }, f.company],
    subject: "{league}: your photo day on {old_date} is cancelled",
    body: para(
      "Hi {contact},",
      "Your photo day for {league} on {old_date} is cancelled.",
      "If you have questions, or would like to pick a new date, reply to this email.",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "delivery.gallery_live",
    group: "coordinators",
    label: "Galleries are live",
    when: "When the office ticks Galleries live on a job. Images can be in the galleries earlier; this is the announcement.",
    sends: "queue",
    fields: [
      f.contact,
      f.league,
      { name: "gallery_link", what: "The league's gallery and shop link, from the job's links", sample: "https://example.com/gallery/river-league", required: true },
      { name: "coupon_note", what: "A sentence with the job's coupon code, when it has one", sample: "Parents can use the code RIVER10 at checkout." },
      { name: "deadline_note", what: "A sentence naming the order deadline, when one is set", sample: "Orders placed by Sun, May 9, 2027 ship with the league order." },
      f.company,
    ],
    subject: "{league}: photos are ready to view and order",
    body: para(
      "Hi {contact},",
      "Photos from {league}'s photo day are live. Please pass this along to your families:",
      "View and order: {gallery_link}",
      "{coupon_note}",
      "{deadline_note}",
      "Parents with questions about an order can reply to this email or write to us, and we will help.",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "delivery.closeout",
    group: "coordinators",
    label: "Season close-out",
    when: "A set number of days after a job is delivered (Settings, closeout.days_after_delivery, 14 unless changed).",
    sends: "queue",
    fields: [
      f.contact,
      f.league,
      { name: "season", what: "The season just photographed", sample: "Spring 2027" },
      { name: "next_season", what: "The next season to book", sample: "Fall 2027" },
      f.company,
    ],
    subject: "{league}: thank you for {season}",
    body: para(
      "Hi {contact},",
      "Thank you for having us photograph {league} this {season}. We hope your families enjoyed their photos.",
      "If there is anything we could have done better on photo day or with orders, we would love to hear it. Just reply to this email.",
      "We are already planning {next_season}. If you know the dates that work for your league, send them over and we will hold one for you.",
      "Thank you,\n{company}",
    ),
  },
  {
    key: "crew.added",
    group: "crew",
    label: "Added to a shift",
    when: "When the office puts a crew member on a shift.",
    sends: "queue",
    fields: [
      { name: "first_name", what: "The crew member's first name, or \"there\"", sample: "Ann" },
      { name: "role", what: "Their position on the shift", sample: "photo attendant" },
      { name: "job", what: "The job's name", sample: "River League" },
      { name: "date", what: "The shift's date", sample: "Sat, Apr 17, 2027" },
      { name: "shift", what: "The date, with the start and end times when they are set", sample: "Sat, Apr 17, 2027, 9:00 AM to 1:00 PM" },
      { name: "place", what: "Where the photo day is", sample: "Main Park, Springfield" },
      { name: "link", what: "Their shifts page", sample: "https://example.com/shifts" },
      f.company,
    ],
    subject: "You're on for {job}, {date}",
    body: para(
      "Hi {first_name},",
      "You're booked as {role} for {job} on {shift}.",
      "Where: {place}",
      "Your shifts are here: {link}",
      "If you can't make it, let the office know as soon as you can.",
      "Thanks,\n{company}",
    ),
  },
  {
    key: "crew.removed",
    group: "crew",
    label: "Taken off a shift",
    when: "When the office takes a crew member off a shift.",
    sends: "queue",
    fields: [
      { name: "first_name", what: "The crew member's first name, or \"there\"", sample: "Ann" },
      { name: "role", what: "Their position on the shift", sample: "photo attendant" },
      { name: "job", what: "The job's name", sample: "River League" },
      { name: "date", what: "The shift's date", sample: "Sat, Apr 17, 2027" },
      { name: "link", what: "Their shifts page", sample: "https://example.com/shifts" },
      f.company,
    ],
    subject: "Change to your shift on {date}",
    body: para(
      "Hi {first_name},",
      "You're no longer booked as {role} for {job} on {date}. Nothing else changes, and you don't need to do anything.",
      "Your shifts are here: {link}",
      "Thanks,\n{company}",
    ),
  },
  {
    key: "crew.changed",
    group: "crew",
    label: "Shift times changed",
    when: "When the office changes the times of a shift a crew member is on.",
    sends: "queue",
    fields: [
      { name: "first_name", what: "The crew member's first name, or \"there\"", sample: "Ann" },
      { name: "role", what: "Their position on the shift", sample: "photo attendant" },
      { name: "job", what: "The job's name", sample: "River League" },
      { name: "date", what: "The shift's date", sample: "Sat, Apr 17, 2027" },
      { name: "times", what: "The shift's new start and end times", sample: "9:30 AM to 1:30 PM" },
      { name: "was", what: "The start and end times before the change", sample: "9:00 AM to 1:00 PM" },
      { name: "place", what: "Where the photo day is", sample: "Main Park, Springfield" },
      { name: "link", what: "Their shifts page", sample: "https://example.com/shifts" },
      f.company,
    ],
    subject: "New times for your shift on {date}",
    body: para(
      "Hi {first_name},",
      "The times for your {role} shift at {job} on {date} have changed.",
      "New times: {times}\nWas: {was}",
      "Where: {place}",
      "Your shifts are here: {link}",
      "If the new times don't work for you, let the office know as soon as you can.",
      "Thanks,\n{company}",
    ),
  },
  {
    key: "crew.signin_invite",
    group: "crew",
    label: "Sign-in invite",
    when: "When the office presses Send sign-in invite on a crew member, or invites several from the Crew sign-in page.",
    sends: "auto",
    fields: [
      { name: "first_name", what: "The crew member's first name, or \"there\"", sample: "Ann" },
      { name: "link", what: "Their own link to choose a password, made when the email is sent", sample: "https://example.com/welcome/your-link", required: true },
      { name: "link_expires", what: "The last day the link works", sample: "Fri, Dec 11, 2026" },
      { name: "email", what: "The email address they sign in with", sample: "ann@example.com" },
      { name: "signin_page", what: "The sign-in page", sample: "https://example.com/login" },
      f.company,
    ],
    subject: "Set up your {company} crew sign-in",
    body: para(
      "Hi {first_name},",
      "{company} now keeps crew shifts, photo day details and pay in one place. Choose a password to get started: {link}",
      "The link works until {link_expires}. After that, ask the office for a new one.",
      "From then on, sign in at {signin_page} with {email} and your password. If you would rather not use a password, the sign-in page can email you a one-time code instead.",
      "Thanks,\n{company}",
    ),
  },
  {
    key: "crew.signin_code",
    group: "crew",
    label: "Sign-in code",
    when: "When a crew member asks the sign-in page to email them a code.",
    sends: "auto",
    fields: [
      { name: "first_name", what: "The crew member's first name, or \"there\"", sample: "Ann" },
      { name: "code", what: "The one-time code", sample: "123456", required: true },
      { name: "minutes", what: "How many minutes the code works for", sample: "60" },
      f.company,
    ],
    subject: "Your {company} sign-in code",
    body: para(
      "Hi {first_name},",
      "Your sign-in code is {code}",
      "Type it into the sign-in page. It works once, for the next {minutes} minutes.",
      "If you did not ask for a code, you can ignore this email.",
      "Thanks,\n{company}",
    ),
  },
  {
    key: "crew.password_reset",
    group: "crew",
    label: "Password reset",
    when: "When a crew member presses Forgot password on the sign-in page.",
    sends: "auto",
    fields: [
      { name: "first_name", what: "The crew member's first name, or \"there\"", sample: "Ann" },
      { name: "link", what: "Their own link to choose a new password", sample: "https://example.com/welcome/your-link", required: true },
      { name: "minutes", what: "How many minutes the link works for", sample: "60" },
      f.company,
    ],
    subject: "Choose a new {company} password",
    body: para(
      "Hi {first_name},",
      "Choose a new password here: {link}",
      "The link works for {minutes} minutes. Your current password keeps working until you choose a new one.",
      "If you did not ask for this, you can ignore this email.",
      "Thanks,\n{company}",
    ),
  },
  {
    key: "makeup.office_alert",
    group: "office",
    label: "Makeup or retake booked or cancelled",
    when: "When a session is booked or cancelled, if Settings, Makeups asks for office emails.",
    sends: "auto",
    fields: [
      f.kind,
      f.Kind,
      { name: "what", what: "\"booked\" or \"cancelled\"", sample: "booked" },
      f.player,
      f.when,
      { name: "facts", what: "The booking's details, one per line", sample: "Player: Ben Example\nLeague: River League\nTeam: U10 Blue\nParent: Dana Example" },
      listLink,
    ],
    subject: "{Kind} {what}: {player}, {when}",
    body: para("A {kind} session was {what} for {when}.", "{facts}", "Bookings and photo slips:\n{link}"),
  },
  {
    key: "makeup.office_digest",
    group: "office",
    label: "Today's makeups and retakes",
    when: "Each morning there are sessions, if Settings, Makeups asks for office emails.",
    sends: "auto",
    fields: [
      { name: "count", what: "How many sessions, in words", sample: "2 makeup or retake sessions" },
      { name: "date", what: "Today's date", sample: "Mon, Mar 1, 2027" },
      { name: "sessions", what: "The day's sessions, one per line", sample: "10:20 AM  Ben Example (Makeup), River League, U10 Blue\n10:30 AM  Lee Example (Retake)" },
      listLink,
    ],
    subject: "{count} today, {date}",
    body: para("On the list for today:", "{sessions}", "Bookings and photo slips:\n{link}"),
  },
];

// Crew texts. The body is the middle of the text: the company's name goes in
// front and how to stop goes after it (lib/messages/texts.ts), as carriers
// expect. Each field's max is the longest it gets, so a save can be checked
// against the two-text limit.
const t = {
  role: { name: "role", what: "Their position, in small letters", sample: "photo attendant", max: 15 },
  Role: { name: "Role", what: "Their position, with a capital", sample: "Photo attendant", max: 15 },
  job: { name: "job", what: "The job's name, cut short past 40 characters", sample: "River League", max: 40 },
  date: { name: "date", what: "The photo day's date", sample: "Sat, Apr 17, 2027", max: 17 },
  shiftsLink: { name: "link", what: "Their shifts page", sample: "https://example.com/shifts", max: 48 },
} satisfies Record<string, MessageField>;

const TEXT_MESSAGES: MessageDef[] = [
  {
    key: "text.crew.added",
    group: "crew_texts",
    channel: "text",
    label: "Added to a shift",
    when: "With the \"Added to a shift\" email, when the office sends it from the approval queue.",
    sends: "queue",
    fields: [t.Role, t.role, { name: "shift", what: "The date, with the start and end times when they are set", sample: "Sat, Apr 17, 2027, 9:00 AM to 1:00 PM", max: 39 }, t.date, t.job, t.shiftsLink],
    subject: "",
    body: "You're on a shift. {Role}, {shift}, {job}. Details: {link}",
  },
  {
    key: "text.crew.removed",
    group: "crew_texts",
    channel: "text",
    label: "Taken off a shift",
    when: "With the \"Taken off a shift\" email, when the office sends it from the approval queue.",
    sends: "queue",
    fields: [t.role, t.Role, t.date, t.job, t.shiftsLink],
    subject: "",
    body: "You've been taken off your {role} shift on {date} ({job}). Your shifts: {link}",
  },
  {
    key: "text.crew.offer",
    group: "crew_texts",
    channel: "text",
    label: "A shift is open",
    when: "When shifts on a photo day are published or opened to the next Level, to crew who can take one. Once per person per day.",
    sends: "auto",
    fields: [
      { name: "shift_is", what: "\"A photographer shift is\" for one position, or \"Shifts are\" for several", sample: "A photographer shift is", max: 26 },
      t.date,
      t.job,
      { ...t.shiftsLink, required: true },
    ],
    subject: "",
    body: "{shift_is} open for you on {date}, {job}. First to take it gets it: {link}",
  },
  {
    key: "text.crew.day_before",
    group: "crew_texts",
    channel: "text",
    label: "Day-before reminder",
    when: "The morning before a photo day, to each crew member on it.",
    sends: "auto",
    fields: [
      t.role,
      t.Role,
      t.job,
      { name: "times", what: "The shift's start and end times, when they are set", sample: "9:00 AM to 1:00 PM", max: 20 },
      { name: "place", what: "Where the photo day is, cut short past 60 characters", sample: "Main Park, Springfield", max: 60 },
      { name: "link", what: "The day's page, with crew, kits and schedule", sample: "https://example.com/field/day", max: 72 },
    ],
    subject: "",
    body: "Reminder, you work tomorrow as {role}, {job}, {times}, {place}. Crew, kits and schedule: {link}",
  },
  {
    key: "text.crew.group_start",
    group: "crew_texts",
    channel: "text",
    label: "Group text: first message",
    when: "When the office starts a group text for a photo day, to everyone on the day who said yes to texts. Every reply reaches the whole group.",
    sends: "compose",
    fields: [
      t.job,
      t.date,
      { name: "times", what: "The day's start and end times, when they are set", sample: "9:00 AM to 1:00 PM", max: 20 },
      { name: "place", what: "Where the photo day is, cut short past 60 characters", sample: "Main Park, Springfield", max: 60 },
      { name: "link", what: "The day's page, with crew, kits and schedule", sample: "https://example.com/field/day", max: 72, required: true },
    ],
    subject: "",
    body: "Crew group for {job}, {date}, {times}, {place}. Day details: {link}",
  },
  {
    key: "text.crew.group_moved",
    group: "crew_texts",
    channel: "text",
    label: "Group text: the crew changed",
    when: "When the office updates a photo day's group text after the crew changed. It is the last message in the old group.",
    sends: "compose",
    fields: [t.job, t.date],
    subject: "",
    body: "The crew for {job} on {date} has changed, so this group is closed. Look for a new group text.",
  },
];

MESSAGES.push(...TEXT_MESSAGES);

const BY_KEY = new Map(MESSAGES.map((m) => [m.key, m]));

export function messageDef(key: string): MessageDef | null {
  return BY_KEY.get(key) ?? null;
}

/** The settings row that holds a company's wording for a message. */
export function settingKeyOf(def: MessageDef) {
  return def.settingKey ?? `message.${def.key}`;
}

export const MESSAGE_SETTING_KEYS = MESSAGES.map(settingKeyOf);

export const SUBJECT_MAX = 300;
export const BODY_MAX = 10000;

/** The company's wording when it has saved one, else the starting text, part by part. */
export function readTemplate(def: MessageDef, value: unknown): Template & { edited: boolean } {
  const v = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const text = (x: unknown, max: number) => (typeof x === "string" && x.trim() && x.length <= max ? x : null);
  const subject = text(v.subject, SUBJECT_MAX) ?? def.subject;
  const body = text(v.body, BODY_MAX) ?? def.body;
  return { subject, body, edited: subject !== def.subject || body !== def.body };
}

const FIELD = /\{([A-Za-z_]+)\}/g;

/** The fill-in fields a piece of wording uses, in order, once each. */
export function fieldsIn(text: string): string[] {
  return [...new Set([...text.matchAll(FIELD)].map((m) => m[1]))];
}

/**
 * Fill a body. Each paragraph (blank line between) is filled on its own, and
 * a paragraph whose fields are all empty is left out, so "Where: {place}"
 * vanishes when there is no place. A name that is not a field stays as typed.
 */
export function fillBody(text: string, words: Record<string, string>): string {
  return text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => {
      const used = fieldsIn(p).filter((name) => name in words);
      if (used.length && used.every((name) => !words[name].trim())) return "";
      return p.replace(FIELD, (all, name: string) => (name in words ? words[name] : all)).trim();
    })
    .filter(Boolean)
    .join("\n\n");
}

/** Fill a subject: one line, no more than 300 characters. */
export function fillSubject(text: string, words: Record<string, string>): string {
  return text
    .replace(FIELD, (all, name: string) => (name in words ? words[name] : all))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SUBJECT_MAX);
}

export function fillTemplate(template: Template, words: Record<string, string>): Template {
  return { subject: fillSubject(template.subject, words), body: fillBody(template.body, words) };
}

/** Write a message: the company's saved wording when there is one, filled with the facts. */
export function renderMessage(key: string, words: Record<string, string>, saved?: SavedMessages | null): Template {
  const def = BY_KEY.get(key);
  if (!def) throw new Error(`unknown message: ${key}`);
  return fillTemplate(readTemplate(def, saved?.[settingKeyOf(def)]), words);
}

export function sampleWords(def: MessageDef): Record<string, string> {
  return Object.fromEntries(def.fields.map((x) => [x.name, x.sample]));
}

/** Why wording cannot be saved, or null. Typos in field names are the usual cause. */
export function templateProblem(def: MessageDef, subject: string, body: string): string | null {
  if (!subject.trim() && def.channel !== "text") return "Write a subject.";
  if (!body.trim()) return "Write the message.";
  if (subject.length > SUBJECT_MAX) return `The subject can be up to ${SUBJECT_MAX} characters.`;
  if (body.length > BODY_MAX) return `The message can be up to ${BODY_MAX.toLocaleString("en-US")} characters.`;
  if (/[\r\n]/.test(subject.trim())) return "The subject must be one line.";
  const known = new Set(def.fields.map((x) => x.name));
  const unknown = fieldsIn(subject + "\n" + body).filter((name) => !known.has(name));
  if (unknown.length) return `This message has no field called {${unknown[0]}}. Check the list of fields.`;
  const missing = def.fields.filter((x) => x.required && !fieldsIn(body).includes(x.name));
  if (missing.length) return `Keep {${missing[0].name}} in the message: ${missing[0].what.charAt(0).toLowerCase()}${missing[0].what.slice(1)}.`;
  return null;
}
