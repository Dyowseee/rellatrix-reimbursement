export const runtime = "nodejs";
import { getServerSession } from "next-auth";
import { Readable } from "stream";
import crypto from "crypto";
import { authOptions, check, clock, drive, sheets, spreadsheetId, sign, readAll, sameRequest, isTester, fail, UserError } from "../../../lib/core";

async function weeklyFolder(name) {
  const parent = process.env.DRIVE_FOLDER_ID;
  const { data } = await drive.files.list({
    q: `'${parent}' in parents and name='${name}' and trashed=false`,
    fields: "files(id)", supportsAllDrives: true, includeItemsFromAllDrives: true,
  });
  if (data.files[0]) return data.files[0].id;
  const made = await drive.files.create({
    requestBody: { name, parents: [parent], mimeType: "application/vnd.google-apps.folder" },
    fields: "id", supportsAllDrives: true,
  });
  return made.data.id;
}


// Employee Number lookup using First Name + Last Name
async function lookup(email, { firstName, lastName }) {
  const norm = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();

  if (!firstName?.trim() || !lastName?.trim()) {
    return { empNo: "" };
  }

const meta = await sheets.get({
  spreadsheetId,
  fields: "properties.title,sheets.properties.title",
});

console.log("SPREADSHEET:", meta.data.properties.title);
console.log(
  "WORKSHEETS:",
  meta.data.sheets.map(s => s.properties.title)
);

console.log(
  "AVAILABLE WORKSHEETS:",
  meta.data.sheets.map((s) => s.properties.title)
);

  // Combine both input fields
  const fullName = norm(`${firstName} ${lastName}`);

  // Read Employee Number (Column A) and Complete Name (Column B)
const { data } = await sheets.values.get({
  spreadsheetId,
  range: "Masterlist!A2:J",
});

  const employees = data.values || [];

  // Find matching complete name
  const matches = employees.filter(
    (e) => norm(e[1]) === fullName
  );

  if (matches.length === 0) {
    return { empNo: "" };
  }

  // Prevent ambiguous duplicate names
  if (matches.length > 1) {
    return { empNo: "", error: "Duplicate employee names found." };
  }

  const emp = matches[0];

  // Return Employee Number from Column A
  const empNo = String(emp[0] || "").trim();

  if (!empNo) {
    return { empNo: "" };
  }

  return { empNo };
}

async function upload(email, body) {
  const { open, week, folder } = clock();
  const who = `${email}|${String(body.empNo).trim().toUpperCase()}|${week}`;
  if (!open || body.ticket !== sign(who)) fail("Your session expired. Press Submit again.");
  const bytes = Buffer.from(String(body.data), "base64");
  if (bytes.length > 1.5e6 || bytes[0] !== 0xff || bytes[1] !== 0xd8) fail("Receipt must be an image under 1.5 MB.");
  const key = sign(`${email}|${week}`);
  const { data: used } = await drive.files.list({
    q: `appProperties has { key='k' and value='${key}' } and trashed=false`,
    fields: "files(id)", pageSize: 40,
  });
  if (!isTester(email) && used.files.length >= 40) fail("Too many uploads this week. Contact HR.");
  const day = Number(body.day), n = Number(body.n);
  // "First Last", letters only (ñ becomes n)
  const fileName = `${body.firstName} ${body.lastName}`.normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z]+/g, " ").trim();
  const file = await drive.files.create({
    requestBody: {
      name: `${fileName} Day${day}${n > 1 ? " (2)" : ""}.jpg`,
      parents: [await weeklyFolder(folder)], appProperties: { k: key },
    },
    media: { mimeType: "image/jpeg", body: Readable.from(bytes) },
    fields: "webViewLink", supportsAllDrives: true,
  });
  const url = file.data.webViewLink;
  return { url, proof: sign(`${who}|${day}|${url}`) };
}

async function submit(email, body) {
  const c = await check(email, body);
  const who = `${email}|${c.empNo}|${c.week}`;
  if (!/^\d{12}$/.test(body.ubAccount)) fail("UB Account Number must be 12 digits.");
  let total = 0;
  const seen = new Set(), cells = [];
  for (let d = 1; d <= 7; d++) {
    const { date = "", amount = "", files = [] } = body.days?.[d - 1] || {};
    const used = date || amount || files.length;
    const value = Number(amount);
    if (used) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(value > 0) || !files.length || files.length > 2)
        fail(`Day ${d} needs a date, an amount and 1 or 2 receipts.`);
      if (seen.has(date)) fail(`Day ${d} repeats a date.`);
      if (files.some((f) => f.proof !== sign(`${who}|${d}|${f.url}`))) fail("A receipt is invalid. Upload it again.");
      seen.add(date);
      total += value;
    }
    cells.push(date, used ? value : "", files.map((f) => f.url).join(" "));
  }
  if (!seen.size) fail("Add at least one day.");

  const t = clock();
  const tx = `RB-${c.week.replaceAll("-", "")}-${c.empNo}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const row = [t.now, email, `${body.firstName.trim()}, ${body.lastName.trim()}`, c.empNo, tx, String(body.dateFilled),
    ...cells, total, body.ubAccount, c.week, t.now, c.approved ? "Submitted" : "Pending verification"];
  // append never overwrites another row, and RAW stops formula injection
  await sheets.values.append({
    spreadsheetId, range: "'Form Responses 1'!A:AF", valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS", requestBody: { values: [row] },
  });
  // If two requests arrived together, only the first row counts
  const { rows } = await readAll();
  const first = rows.findIndex((r) => sameRequest(r, email, c.empNo, c.week));
  if (first >= 0 && rows[first][4] !== tx) {
    const mine = rows.findIndex((r) => r[4] === tx);
    await sheets.values.update({ spreadsheetId, range: `'Form Responses 1'!AF${mine + 2}`,
      valueInputOption: "RAW", requestBody: { values: [["Duplicate"]] } });
    fail(`You already submitted this week. Transaction: ${rows[first][4]}`);
  }
  if (!c.linked) await sheets.values.update({ spreadsheetId, range: `Masterlist!J${c.sheetRow}`,
    valueInputOption: "RAW", requestBody: { values: [[email]] } });
  return { tx, time: t.now };
}

export async function POST(req) {
  try {
    const email = (await getServerSession(authOptions))?.user?.email?.toLowerCase();
    if (!email) fail("Please sign in again.");
    const body = await req.json();
    if (body.action === "lookup") return Response.json(await lookup(email, body));
    if (body.action === "upload") return Response.json(await upload(email, body));
    if (body.action === "submit") return Response.json(await submit(email, body));
    const c = await check(email, body);
    return Response.json({ ticket: sign(`${email}|${c.empNo}|${c.week}`) });
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    return Response.json({ error: e instanceof UserError || process.env.NODE_ENV !== "production" ? e.message : "Something went wrong. Please try again." }, { status: 400 });
  }
}