import Google from "next-auth/providers/google";
import { google } from "googleapis";
import crypto from "crypto";

const DOMAINS = ["rellatrix.com", "rellatrix.watney.com"];
export const authOptions = {
  providers: [Google({ clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET })],
  callbacks: {
    signIn: ({ profile }) => !!profile?.email_verified && DOMAINS.includes(profile.email.toLowerCase().split("@")[1]),
  },
};

const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
auth.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
export const drive = google.drive({ version: "v3", auth });
export const sheets = google.sheets({ version: "v4", auth }).spreadsheets;
export const spreadsheetId = process.env.SPREADSHEET_ID;

export class UserError extends Error {}
export const fail = (m) => { throw new UserError(m); };

// Manila is UTC+8 all year, so shift the clock and read the UTC fields.
export function clock() {
  const d = new Date(Date.now() + 8 * 3600e3);
  const day = d.getUTCDay();
  const open = day === 0 || (day === 1 && d.getUTCHours() < 15) ||
    (process.env.NODE_ENV !== "production" && process.env.TEST_OPEN === "1");
  const date = (offset) => new Date(d.getTime() + offset * 864e5).toISOString().slice(0, 10);
  const sinceTue = (day + 5) % 7;
  const us = (s) => `${s.slice(5, 7)}-${s.slice(8)}-${s.slice(0, 4)}`;
  return {
    open,
    week: date(-day),
    now: d.toISOString().slice(0, 19).replace("T", " "),
    folder: `Week of ${us(date(-sinceTue))} to ${us(date(6 - sinceTue))}`,
  };
}

export const sign = (s) => crypto.createHmac("sha256", process.env.NEXTAUTH_SECRET).update(s).digest("base64url");

const norm = (s) => String(s || "").normalize("NFD").toLowerCase().replace(/[^a-z]/g, "");

// Columns: AA transaction, AB employee #, AC week, AD request time, AE status
export async function readAll() {
  const { data } = await sheets.values.batchGet({
    spreadsheetId,
    ranges: ["Masterlist!A2:K", "Rotation!A2:B", "'Form Responses 1'!A2:AF"],
  });
  const [employees = [], rotation = [], rows = []] = data.valueRanges.map((r) => r.values);
  return { employees, rotation, rows };
}

// Emails in TEST_EMAILS (.env.local) can submit any number of times
export const isTester = (email) =>
  (process.env.TEST_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).includes(email);

export const sameRequest = (r, email, empNo, week) =>
  !isTester(email) && r[29] === week && !["Cancelled", "Duplicate"].includes(r[31]) && (r[1] === email || r[3] === empNo);

export async function check(email, { empNo, firstName, lastName }) {
  const { open, week } = clock();
  if (!open) fail("The portal is locked. It opens Sunday 12:00 AM to Monday 3:00 PM (PHT).");
  const { employees, rotation, rows } = await readAll();
  empNo = String(empNo || "").trim().toUpperCase();
  const i = employees.findIndex((e) => e[0]?.trim().toUpperCase() === empNo);
  const emp = employees[i];
  if (!emp || norm(emp[1]) !== norm(`${firstName}${lastName}`)) fail("Employee # and name don't match our list.");
  const linked = emp[9]?.trim().toLowerCase();
  if (linked && linked !== email) fail("This Employee # is linked to another email. Contact HR.");
  if (employees.some((e, n) => n !== i && e[9]?.trim().toLowerCase() === email))
    fail("Your email is already linked to another Employee #. Contact HR.");
  const shift = rotation.find((g) => g[0] === emp[8])?.[1]?.trim().toUpperCase();
  if (process.env.SKIP_SHIFT_CHECK !== "1" && !["B", "C"].includes(shift)) fail("Only Shift B and Shift C can request reimbursement.");
  const prior = rows.find((r) => sameRequest(r, email, empNo, week));
  if (prior) fail(`You already submitted this week. Transaction: ${prior[4]}`);
  return { empNo, week, sheetRow: i + 2, linked, approved: emp[10] === "Approved" };
}
