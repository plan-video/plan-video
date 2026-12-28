// Sends the What's new email to everyone with Product updates on, from WELCOME_FROM through the publisher's
// Resend key. Run it on the server from the publisher's folder, a dry run first:
//
//   node scripts/send-update.mjs --dry-run    how many would get it
//   node scripts/send-update.mjs              send it
//
// Everyone sent is noted in update_emails, so running it again never emails anyone twice.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { createDb } from "../db.mjs";
import { createMailer } from "../notices.mjs";
import { MAX_TRIES } from "../once-emails.mjs";
import { createUnsubscribe } from "../unsubscribe.mjs";
import { createUpdateEmails } from "../update-emails.mjs";
import { composeWhatsNew } from "../whats-new-email.mjs";

const CAMPAIGN = "whats-new-2026-12";
/** Resend takes 2 emails a second on its standard plan. */
const GAP_MS = 600;

function loadEnv(path) {
  const env = {};
  let text = "";
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return env;
  }
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq !== -1) env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

const paced = (mailer) => {
  let next = 0;
  return {
    async send(email) {
      const wait = next - Date.now();
      if (wait > 0) await new Promise((done) => setTimeout(done, wait));
      next = Date.now() + GAP_MS;
      return mailer.send(email);
    },
  };
};

const { values } = parseArgs({ options: { "dry-run": { type: "boolean" } } });

const dir = process.env.PLAN_VIDEO_ENV_DIR || "/etc/plan-video";
const own = loadEnv(process.env.PUBLISHER_ENV || `${dir}/publisher.env`);
const supabaseUrl = own.SUPABASE_URL || loadEnv(`${dir}/r2.env`).SUPABASE_URL;
const publicUrl = own.PUBLIC_URL || "https://plan.video";
if (!supabaseUrl || !own.SUPABASE_SERVICE_ROLE_KEY || !own.TOKEN_KEY || !own.RESEND_API_KEY || !own.WELCOME_FROM) {
  console.error("send-update: publisher.env needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, TOKEN_KEY, RESEND_API_KEY and WELCOME_FROM");
  process.exit(1);
}

const db = createDb({ url: supabaseUrl, serviceKey: own.SUPABASE_SERVICE_ROLE_KEY });
const emails = createUpdateEmails({
  db,
  mailer: paced(createMailer({ apiKey: own.RESEND_API_KEY, from: own.WELCOME_FROM })),
  unsubscribe: createUnsubscribe({ db, key: own.TOKEN_KEY, publicUrl }),
  campaign: CAMPAIGN,
  email: composeWhatsNew({ publicUrl }),
});

if (values["dry-run"]) {
  const due = await db.rpc("publisher_update_emails_due", { campaign: CAMPAIGN, max_attempts: MAX_TRIES, size: 1_000_000 });
  console.log(`${CAMPAIGN}: ${due.length} due; nothing sent`);
  process.exit(0);
}

let total = 0;
for (;;) {
  const sent = await emails.send();
  if (!sent) break;
  total += sent;
  console.log(`${CAMPAIGN}: ${total} sent so far`);
}
console.log(`${CAMPAIGN}: done, ${total} sent. Anyone Resend couldn't take yet is tried again on the next run.`);
