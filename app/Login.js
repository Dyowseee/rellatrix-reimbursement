"use client";
import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import s from "./Login.module.css";

export default function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("error");
    if (code === "AccessDenied") setError("Use your Rellatrix work account to sign in.");
    else if (code) setError("Sign-in didn't work. Try again, or contact your administrator.");
  }, []);

  return (
    <div className={s.screen}>
      <section className={s.card}>
        <img src="/rellatrix-logo.jpg" alt="Rellatrix logo" style={{ maxWidth: 180, maxHeight: 80, marginBottom: 16 }} />
        <h1>Sign in</h1>
        <p>Use your Rellatrix work account</p>
        {error && <div role="alert" className={s.error}>{error}</div>}
        <form onSubmit={(e) => {
          e.preventDefault();
          const email = new FormData(e.target).get("email").trim().toLowerCase();
          if (!/@rellatrix(\.watney)?\.com$/.test(email)) return setError("Enter your @rellatrix.com or @rellatrix.watney.com email.");
          setBusy(true);
          // Google asks for the password on its own page
          signIn("google", { callbackUrl: "/" }, { login_hint: email });
        }}>
          <label>Work email<input name="email" type="email" autoComplete="email" required /></label>
          <button disabled={busy}>{busy ? "Opening Google..." : "Next"}</button>
        </form>
        <small>For @rellatrix.com and @rellatrix.watney.com accounts.<br />Open Sunday 12:00 AM to Monday 3:00 PM (PHT).</small>
      </section>
    </div>
  );
}