"use client";
import { useState, useEffect, useRef } from "react";
import Login from "./Login";
import { SessionProvider, useSession, signIn, signOut } from "next-auth/react";


async function api(body) {
  const res = await fetch("/api/reimburse", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  const contentType = res.headers.get("content-type") || "";
  const raw = await res.text();

  let data;

  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(
      `API returned non-JSON. Status: ${res.status}. ` +
      `Content-Type: ${contentType}. ` +
      `Response: ${raw.slice(0, 200)}`
    );
  }

  if (!res.ok) {
    throw new Error(data.error || "Request failed.");
  }

  return data;
}


async function compress(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = img.width * scale;
  canvas.height = img.height * scale;
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.75).split(",")[1];
}

function Portal() {
  const { data: session, status } = useSession();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  const [looking, setLooking] = useState(false);
  const [note, setNote] = useState("");
  const timer = useRef();
  const latest = useRef(0);

  // Runs shortly after typing stops in either name box
  function fillEmpNo(e) {
    const { firstName, lastName, empNo } = e.target.form.elements;
    const id = ++latest.current;
    clearTimeout(timer.current);
    empNo.value = "";
    setNote("");
    const ready = firstName.value.trim() && lastName.value.trim();
    setLooking(false);
    if (!ready) return;
    timer.current = setTimeout(async () => {
      setLooking(true);
      let text = "";
      try {
        const found = await api({ action: "lookup", firstName: firstName.value, lastName: lastName.value });
        if (id !== latest.current) return;
        empNo.value = found.empNo;
        if (!found.empNo) text = "No Employee # found. Check your name or contact HR.";
      } catch (err) {
        if (id !== latest.current) return;
        text = err.message;
      }
      setNote(text);
      setLooking(false);
    }, 1500);
  }

  async function onSubmit(e) {
    e.preventDefault();
    const form = new FormData(e.target);
    const get = (k) => String(form.get(k) || "").trim();
    const who = { empNo: get("empNo"), firstName: get("firstName"), lastName: get("lastName") };
    setBusy(true);
    try {
      setMsg("Checking your details...");
      const { ticket } = await api({ ...who, action: "check" });
      const days = [];
      for (let d = 1; d <= 7; d++) {
        const day = { date: get(`date${d}`), amount: get(`amount${d}`), files: [] };
        const picked = [1, 2].map((n) => form.get(`file${d}_${n}`)).filter((f) => f?.size);
        if ((day.date || day.amount || picked.length) && !(day.date && day.amount > 0 && picked.length))
          throw new Error(`Day ${d} needs a date, an amount and a receipt.`);
        for (const [i, f] of picked.entries()) {
          setMsg(`Uploading Day ${d} receipt ${i + 1}...`);
          day.files.push(await api({ ...who, action: "upload", ticket, day: d, n: i + 1, data: await compress(f) }));
        }
        days.push(day);
      }
      setMsg("Saving your request...");
      setDone(await api({ ...who, action: "submit", days, dateFilled: get("dateFilled"), ubAccount: get("ubAccount") }));
      setMsg("");
    } catch (err) {
      setMsg(err.message);
    }
    setBusy(false);
  }

  const field = (label, name, props) => <label>{label}<input name={name} {...props} /></label>;

  if (status !== "loading" && !session) return <Login />;

  return (
    <main>
      {looking && (
        <div role="status" style={{ position: "fixed", inset: 0, zIndex: 10, display: "grid", placeContent: "center", justifyItems: "center", background: "#fff", color: "#1f1f1f" }}>
          <svg width="56" height="56" viewBox="0 0 50 50" aria-hidden="true">
            <circle cx="25" cy="25" r="20" fill="none" stroke="#d94e1f" strokeWidth="5" strokeDasharray="90 40">
              <animateTransform attributeName="transform" type="rotate" from="0 25 25" to="360 25 25" dur="0.9s" repeatCount="indefinite" />
            </circle>
          </svg>
          <p>Please wait...</p>
        </div>
      )}
      <img src="/rellatrix-logo.jpg" alt="Rellatrix logo" style={{ display: "block", maxWidth: 180, maxHeight: 80, margin: "0 auto 16px" }} />
      <h1>Rellatrix Reimbursement System</h1>
      {status === "loading" ? <p>Loading...</p> : !session ? (
        <>
          <p>Sign in with your @rellatrix.com or @rellatrix.watney.com account.</p>
          <button onClick={() => signIn("google")}>Sign in with Google</button>
        </>
      ) : done ? (
        <p>Request sent. Transaction <b>{done.tx}</b>, {done.time} PHT.</p>
      ) : (
        <form onSubmit={onSubmit}>
          <p>{session.user.email}. One request per week, Sunday 12:00 AM to Monday 3:00 PM (PHT).</p>
          <fieldset>
            <legend>Employee</legend>
            {field("First name", "firstName", { required: true, onChange: fillEmpNo })}
            {field("Last name", "lastName", { required: true, onChange: fillEmpNo })}
            {field("Employee #", "empNo", { required: true, readOnly: true, tabIndex: -1, style: { opacity: 0.6, cursor: "not-allowed" }, placeholder: looking ? "Please wait..." : "Fills in from your name" })}
            <p role="status">{note}</p>
            {field("Date filled", "dateFilled", { required: true, type: "date" })}
          </fieldset>
          {[1, 2, 3, 4, 5, 6, 7].map((d) => (
            <fieldset key={d}>
              <legend>Reimburse Day {d}</legend>
              {field("Date", `date${d}`, { type: "date" })}
              {field("Amount (PHP)", `amount${d}`, { type: "number", min: "0.01", step: "0.01" })}
              {field("Receipt 1", `file${d}_1`, { type: "file", accept: "image/jpeg,image/png" })}
              {field("Receipt 2 (optional)", `file${d}_2`, { type: "file", accept: "image/jpeg,image/png" })}
            </fieldset>
          ))}
          <fieldset>
            <legend>UB account</legend>
            {field("12-digit account number", "ubAccount", { required: true, inputMode: "numeric", pattern: "\\d{12}", maxLength: 12 })}
          </fieldset>
          <button disabled={busy || looking}>{busy ? "Please wait..." : "Submit request"}</button>
        </form>
      )}
      <p role="status">{msg}</p>
      {session && <button onClick={() => signOut()}>Sign out</button>}
    </main>
  );
}

export default function Page() {
  return <SessionProvider><Portal /></SessionProvider>;
}