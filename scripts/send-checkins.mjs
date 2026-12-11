// Runs on GitHub Actions twice an hour. Sends a check-in push when one is due.
// PUSH_CONFIG comes from the repo secret (made in the app: Settings > Notifications > Setup code).
import { execSync } from "node:child_process";

const raw = process.env.PUSH_CONFIG;
if (!raw) { console.log("No PUSH_CONFIG secret yet. Nothing to send."); process.exit(0); }
const cfg = JSON.parse(raw);

let meal = process.env.TEST_MEAL || "";
if (!meal) {
  // The run at :27 targets :30, the run at :57 targets the next :00. Late runs (GitHub can lag) still map to the right slot.
  const sched = process.env.SCHEDULE || "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: cfg.tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date()).map(p => [p.type, p.value]));
  let h = +parts.hour, m = +parts.minute, target;
  if (sched.startsWith("27")) target = { h: m >= 27 ? h : (h + 23) % 24, m: 30 };
  else if (sched.startsWith("57")) target = { h: m >= 57 ? (h + 1) % 24 : h, m: 0 };
  else target = { h, m: m < 30 ? 0 : 30 };
  const slot = String(target.h).padStart(2, "0") + ":" + String(target.m).padStart(2, "0");
  meal = Object.keys(cfg.times).find(k => cfg.times[k] === slot) || "";
  console.log(`Local time ${parts.hour}:${parts.minute} (${cfg.tz}), slot ${slot}, check-in: ${meal || "none"}`);
}
if (!meal) process.exit(0);

execSync("npm install --no-save --silent web-push@3.6.7", { stdio: "inherit" });
const webpush = (await import("web-push")).default;
webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
try {
  await webpush.sendNotification(cfg.subscription, JSON.stringify({ meal }), { TTL: 3600, urgency: "high" });
  console.log("Sent " + meal + " check-in.");
} catch (e) {
  console.error("Push failed:", e.statusCode, e.body || e.message);
  if (e.statusCode === 404 || e.statusCode === 410)
    console.error("The phone's subscription expired. In the app: Settings > Turn on, then update the PUSH_CONFIG secret.");
  process.exit(1);
}
