import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarBlank,
  Check,
  Clock,
  Copy,
  EnvelopeSimple,
  GlobeHemisphereWest,
  GoogleLogo,
  LinkSimple,
  LockKey,
  MagnifyingGlass,
  ShieldCheck,
  SignOut,
  TelegramLogo,
  Trash,
  Users,
  VideoCamera,
} from "@phosphor-icons/react";

const API_URL = import.meta.env.VITE_API_URL || "/api";
const DRAFT_KEY = "calendar-booking-draft";
const DEMO_BOOKINGS_KEY = "calendar-demo-bookings";
const DEVICE_KEY = "calendar-device-id";

const steps = ["Your details", "Choose time", "Meeting details", "Confirm", "Done"];
const times = ["09:00", "10:30", "12:00", "14:00", "15:30", "17:00"];

const initialDraft = {
  firstName: "",
  lastName: "",
  email: "",
  authProvider: "email",
  date: "",
  time: "",
  codes: ["", "", "", "", ""],
};

function loadDraft() {
  try {
    return { ...initialDraft, ...JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}") };
  } catch {
    return initialDraft;
  }
}

function localBookings() {
  try {
    return JSON.parse(localStorage.getItem(DEMO_BOOKINGS_KEY) || "[]");
  } catch {
    return [];
  }
}

function deviceId() {
  let value = localStorage.getItem(DEVICE_KEY);
  if (!value) {
    value = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, value);
  }
  return value;
}

async function deviceFingerprint() {
  const source = [navigator.userAgent, navigator.language, navigator.platform, screen.width, screen.height, screen.colorDepth, Intl.DateTimeFormat().resolvedOptions().timeZone].join("|");
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, "0")).join("");
}

function initials(firstName, lastName) {
  return `${firstName?.[0] || ""}${lastName?.[0] || ""}`.toUpperCase();
}

function formatDate(date) {
  if (!date) return "Not selected";
  return new Intl.DateTimeFormat("en", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${date}T12:00:00`));
}

function Logo() {
  return (
    <a className="brand" href="/" aria-label="Meeting home">
      <span className="brand-mark"><img src="/meeting-logo.svg" alt="" /></span>
      <span>Meeting</span>
    </a>
  );
}

function Progress({ current }) {
  return (
    <nav className="progress" aria-label="Booking progress">
      {steps.map((label, index) => (
        <div className={`progress-step ${index === current ? "active" : ""} ${index < current ? "complete" : ""}`} key={label}>
          <span className="step-number">{index < current ? <Check weight="bold" /> : index + 1}</span>
          <span>{label}</span>
          {index < steps.length - 1 && <i />}
        </div>
      ))}
    </nav>
  );
}

function MeetingSummary({ draft, compact = false }) {
  return (
    <aside className={`summary ${compact ? "summary-compact" : ""}`}>
      <h2>Your meeting</h2>
      <SummaryRow icon={<CalendarBlank />} label="Meeting type" value="Consultation" />
      <SummaryRow icon={<Clock />} label="Duration" value="60 minutes" />
      <SummaryRow icon={<GlobeHemisphereWest />} label="Time zone" value="Asia / Tashkent (UTC+5)" />
      <SummaryRow icon={<VideoCamera />} label="Platform" value={<span>Microsoft Teams <b className="online">Online</b></span>} />
      {draft.date && <SummaryRow icon={<Check />} label="Selected time" value={<span>{formatDate(draft.date)}<br />{draft.time}</span>} />}
    </aside>
  );
}

function SummaryRow({ icon, label, value }) {
  return (
    <div className="summary-row">
      <span className="icon-tile">{icon}</span>
      <div><small>{label}</small><strong>{value}</strong></div>
    </div>
  );
}

function Field({ label, ...props }) {
  return <label className="field"><span>{label}</span><input {...props} /></label>;
}

function TelegramLogin({ onAuth, onError, botUsername }) {
  useEffect(() => {
    if (!botUsername) return;
    window.onTelegramAuth = async (user) => {
      try {
        const response = await fetch("/api/auth/telegram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(user) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Telegram login failed.");
        onAuth(result);
      } catch (error) { onError(error.message); }
    };
    const container = document.getElementById("telegram-login-container");
    container.innerHTML = "";
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.dataset.telegramLogin = botUsername;
    script.dataset.size = "large";
    script.dataset.radius = "7";
    script.dataset.userpic = "false";
    script.dataset.onauth = "onTelegramAuth(user)";
    container.appendChild(script);
    return () => { delete window.onTelegramAuth; };
  }, [botUsername, onAuth, onError]);
  return <div id="telegram-login-container" className="telegram-login" />;
}

function DetailsStep({ draft, update, error, verificationCode, setVerificationCode, verificationSent, emailVerified, resetVerification, loginWithGoogle, loginWithYandex, socialBusy, authConfig, onSocialAuth, setError }) {
  return (
    <section className="step-content">
      <div className="eyebrow">Step 1 of 5</div>
      <h1>Let’s start with<br />your details</h1>
      <p className="lead">Enter your details so we can create and manage your booking.</p>
      <div className="field-grid">
        <Field label="First name" value={draft.firstName} onChange={(e) => update({ firstName: e.target.value })} placeholder="Enter your first name" autoComplete="given-name" />
        <Field label="Last name" value={draft.lastName} onChange={(e) => update({ lastName: e.target.value })} placeholder="Enter your last name" autoComplete="family-name" />
      </div>
      <Field label="Email address" type="email" value={draft.email} onChange={(e) => { update({ email: e.target.value, authProvider: "email" }); resetVerification(); }} placeholder="Enter your email address" autoComplete="email" />
      <p className="field-note"><EnvelopeSimple /> We’ll send a verification code and reminders to this address.</p>
      {verificationSent && draft.authProvider === "email" && (
        <div className={`verification-box ${emailVerified ? "verified" : ""}`}>
          <span className="icon-tile">{emailVerified ? <Check weight="bold" /> : <EnvelopeSimple />}</span>
          <div>
            <strong>{emailVerified ? "Email verified" : "Check your inbox"}</strong>
            <span>{emailVerified ? "You can continue to choose a meeting time." : `We sent a six-digit code to ${draft.email}. It expires in 10 minutes.`}</span>
          </div>
          {!emailVerified && <input aria-label="Six-digit verification code" value={verificationCode} onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" maxLength="6" placeholder="000000" />}
        </div>
      )}
      <div className="divider"><span>or continue with</span></div>
      <div className="providers">
        <ProviderButton active={draft.authProvider === "google"} disabled={socialBusy} onClick={loginWithGoogle} icon={<GoogleLogo weight="bold" />} label="Google" />
        <ProviderButton active={draft.authProvider === "yandex"} disabled={socialBusy} onClick={loginWithYandex} icon={<strong className="yandex">Y</strong>} label="Yandex" />
        <div className={draft.authProvider === "telegram" ? "telegram-provider selected" : "telegram-provider"}><TelegramLogo weight="fill" /><TelegramLogin botUsername={authConfig.telegramBotUsername} onAuth={onSocialAuth} onError={setError} /></div>
      </div>
      {error && <p className="form-error">{error}</p>}
    </section>
  );
}

function ProviderButton({ active, icon, label, onClick, disabled }) {
  return <button type="button" disabled={disabled} className={`provider ${active ? "selected" : ""}`} onClick={onClick}>{icon}<span>{label}</span>{active && <Check className="provider-check" weight="bold" />}</button>;
}

function DateStep({ draft, update, bookedSlots }) {
  const today = new Date();
  const dates = Array.from({ length: 10 }, (_, i) => {
    const date = new Date(today);
    date.setDate(today.getDate() + i + 1);
    return date;
  });
  return (
    <section className="step-content">
      <div className="eyebrow">Step 2 of 5</div>
      <h1>Choose a time<br />that works</h1>
      <p className="lead">Available times are shown in Asia / Tashkent time.</p>
      <div className="date-strip">
        {dates.map((date) => {
          const value = date.toISOString().slice(0, 10);
          return <button type="button" key={value} className={draft.date === value ? "selected" : ""} onClick={() => update({ date: value, time: "" })}><small>{date.toLocaleDateString("en", { weekday: "short" })}</small><strong>{date.getDate()}</strong><span>{date.toLocaleDateString("en", { month: "short" })}</span></button>;
        })}
      </div>
      <h3 className="section-title">Available times</h3>
      <div className="time-grid">
        {times.map((time) => {
          const unavailable = bookedSlots.includes(`${draft.date}T${time}`);
          return <button type="button" key={time} disabled={!draft.date || unavailable} className={draft.time === time ? "selected" : ""} onClick={() => update({ time })}>{time}{unavailable && <small>Booked</small>}</button>;
        })}
      </div>
      <div className="timezone-note"><GlobeHemisphereWest /> Times use UTC+5. Your meeting will be added to the calendar in the correct timezone.</div>
    </section>
  );
}

function CodesStep({ draft, update }) {
  const updateCode = (index, value) => {
    const codes = [...draft.codes];
    codes[index] = value.replace(/\D/g, "").slice(0, 4);
    update({ codes });
  };
  return (
    <section className="step-content">
      <div className="eyebrow">Step 3 of 5</div>
      <h1>Add your five<br />reference codes</h1>
      <p className="lead">Enter five independent four-digit values. We’ll attach them to the booking for the administrator.</p>
      <div className="codes-grid">
        {draft.codes.map((code, index) => <Field key={index} label={`Code ${index + 1}`} value={code} onChange={(e) => updateCode(index, e.target.value)} inputMode="numeric" maxLength="4" placeholder="0000" />)}
      </div>
    </section>
  );
}

function ConfirmStep({ draft, submitting, error }) {
  return (
    <section className="step-content confirm-step">
      <div className="eyebrow">Step 4 of 5</div>
      <h1>Everything looks<br />good</h1>
      <p className="lead">Review the information below. The booking cannot be repeated after confirmation.</p>
      <div className="review-list">
        <Review label="Participant" value={`${draft.firstName} ${draft.lastName}`} />
        <Review label="Email" value={draft.email} />
        <Review label="Date and time" value={`${formatDate(draft.date)}, ${draft.time}`} />
        <Review label="Reference codes" value={draft.codes.join(" · ")} mono />
        <Review label="Sign-in method" value={draft.authProvider === "email" ? "Email verification" : draft.authProvider} />
      </div>
      {submitting && <p className="saving"><span /> Creating your Microsoft Teams booking…</p>}
      {error && <p className="form-error">{error}</p>}
    </section>
  );
}

function Review({ label, value, mono }) {
  return <div><small>{label}</small><strong className={mono ? "mono" : ""}>{value}</strong></div>;
}

function DoneStep({ booking }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(booking.meetLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <section className="step-content done-step">
      <span className="success-icon"><Check weight="bold" /></span>
      <div className="eyebrow">Booking confirmed</div>
      <h1>Your meeting<br />is ready</h1>
      <p className="lead">A confirmation has been prepared for {booking.email}.</p>
      <div className="meet-link"><VideoCamera weight="duotone" /><div><small>Microsoft Teams link</small><a href={booking.meetLink} target="_blank" rel="noreferrer">{booking.meetLink}</a></div><button type="button" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy"}</button></div>
      <div className="done-details"><CalendarBlank /><div><strong>{formatDate(booking.date)} at {booking.time}</strong><span>Asia / Tashkent · 60 minutes</span></div></div>
      <div className="meeting-rules">
        <h3>Meeting rules</h3>
        <ul>
          <li>Only one booking is allowed per person, email address, and IP address.</li>
          <li>Only one participant can book each time slot.</li>
          <li>Join the Microsoft Teams link on time and use the same name as in the booking.</li>
          <li>Keep the meeting link private and do not share it with other people.</li>
          <li>If you cannot attend, contact the administrator before the meeting starts.</li>
        </ul>
      </div>
      {booking.demo && <p className="demo-note">Demo mode: configure Microsoft Graph to create a real Teams meeting automatically.</p>}
    </section>
  );
}

function BookingApp() {
  const [draft, setDraft] = useState(loadDraft);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [booking, setBooking] = useState(null);
  const [bookedSlots, setBookedSlots] = useState([]);
  const [verificationSent, setVerificationSent] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [emailVerified, setEmailVerified] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [socialBusy, setSocialBusy] = useState(false);
  const [identityEligible, setIdentityEligible] = useState(false);
  const [authConfig, setAuthConfig] = useState({ googleClientId: "", telegramBotUsername: "" });

  useEffect(() => localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)), [draft]);
  useEffect(() => {
    fetch(`${API_URL}/bookings/slots`).then((r) => r.ok ? r.json() : Promise.reject()).then(setBookedSlots).catch(() => setBookedSlots(localBookings().map((item) => `${item.date}T${item.time}`)));
  }, []);
  useEffect(() => { fetch("/api/auth/config").then((response) => response.json()).then(setAuthConfig).catch(() => setError("Social login configuration could not be loaded.")); }, []);
  const update = (patch) => { setDraft((value) => ({ ...value, ...patch })); setError(""); };
  const validate = () => {
    if (step === 0 && (!draft.firstName.trim() || !draft.lastName.trim() || !/^\S+@\S+\.\S+$/.test(draft.email))) return "Enter your first name, last name, and a valid email address.";
    if (step === 1 && (!draft.date || !draft.time)) return "Choose an available date and time.";
    if (step === 2 && draft.codes.some((code) => !/^\d{4}$/.test(code))) return "Each reference code must contain exactly four digits.";
    return "";
  };
  const resetVerification = () => { setVerificationSent(false); setVerificationCode(""); setEmailVerified(false); setIdentityEligible(false); };
  const checkEligibility = useCallback(async (profile) => {
    const fingerprint = await deviceFingerprint();
    const response = await fetch(`${API_URL}/bookings/check-eligibility`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Device-ID": deviceId(), "X-Device-Fingerprint": fingerprint },
      body: JSON.stringify(profile),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "This account cannot create another meeting.");
    return true;
  }, []);
  const onSocialAuth = useCallback(async (profile) => {
    const resolved = {
      ...profile,
      firstName: draft.firstName || profile.firstName,
      lastName: draft.lastName || profile.lastName,
      email: profile.email?.endsWith("@telegram.local") && draft.email ? draft.email : profile.email || draft.email,
    };
    setDraft((current) => ({ ...current, ...resolved, authProvider: profile.provider }));
    try {
      await checkEligibility(resolved);
      setEmailVerified(true); setIdentityEligible(true); setVerificationSent(false); setError("");
    } catch (eligibilityError) {
      setEmailVerified(false); setIdentityEligible(false); setError(eligibilityError.message);
    } finally {
      setSocialBusy(false);
    }
  }, [checkEligibility, draft.email, draft.firstName, draft.lastName]);
  useEffect(() => {
    const receiveYandex = (event) => {
      if (event.origin !== window.location.origin || typeof event.data !== "string") return;
      try { const profile = JSON.parse(event.data); if (profile.provider === "yandex") onSocialAuth(profile); } catch {}
    };
    window.addEventListener("message", receiveYandex);
    return () => window.removeEventListener("message", receiveYandex);
  }, [onSocialAuth]);
  const loadGoogle = () => new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) { existing.addEventListener("load", resolve, { once: true }); return; }
    const script = document.createElement("script"); script.src = "https://accounts.google.com/gsi/client"; script.async = true; script.onload = resolve; script.onerror = () => reject(new Error("Google login could not be loaded.")); document.head.appendChild(script);
  });
  const loginWithGoogle = async () => {
    setSocialBusy(true); setError("");
    try {
      await loadGoogle();
      if (!authConfig.googleClientId) throw new Error("Google Client ID is not configured.");
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: authConfig.googleClientId,
        scope: "openid email profile",
        callback: async (token) => {
          try {
            if (token.error) throw new Error(token.error_description || token.error);
            const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${token.access_token}` } });
            const profile = await response.json();
            if (!response.ok) throw new Error("Google profile could not be loaded.");
            await onSocialAuth({ provider: "google", firstName: profile.given_name, lastName: profile.family_name, email: profile.email });
          } catch (error) { setError(error.message); setSocialBusy(false); }
        },
        error_callback: () => { setError("Google sign-in was cancelled or blocked. Add http://127.0.0.1:5173 to Authorized JavaScript origins in Google Cloud."); setSocialBusy(false); },
      });
      client.requestAccessToken({ prompt: "select_account" });
    } catch (error) { setError(error.message); setSocialBusy(false); }
  };
  const loginWithYandex = () => {
    setSocialBusy(true); setError("");
    const popup = window.open("/api/auth/yandex/start", "yandex-login", "popup,width=520,height=720");
    if (!popup) { setError("Allow popups to sign in with Yandex."); setSocialBusy(false); }
    setTimeout(() => setSocialBusy(false), 1500);
  };
  const next = async () => {
    const message = validate();
    if (message) return setError(message);
    if (step === 0 && draft.authProvider !== "email" && !identityEligible) return setError("Sign in successfully before continuing.");
    if (step === 0 && draft.authProvider === "email" && !emailVerified) {
      setEmailBusy(true);
      try {
        if (!verificationSent) await checkEligibility(draft);
        const endpoint = verificationSent ? "/api/email/verify-code" : "/api/email/send-code";
        const body = verificationSent ? { email: draft.email, code: verificationCode } : { email: draft.email, firstName: draft.firstName };
        const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Email verification failed.");
        if (!verificationSent) {
          setVerificationSent(true);
          setError("");
          return;
        }
        await checkEligibility(draft);
        setEmailVerified(true);
        setIdentityEligible(true);
      } catch (emailError) {
        setError(emailError.message);
        return;
      } finally {
        setEmailBusy(false);
      }
    }
    setStep((value) => Math.min(4, value + 1));
  };
  const submit = async () => {
    setSubmitting(true); setError("");
    const payload = { ...draft, startAt: `${draft.date}T${draft.time}:00+05:00` };
    try {
      const fingerprint = await deviceFingerprint();
      const response = await fetch(`${API_URL}/bookings`, { method: "POST", headers: { "Content-Type": "application/json", "X-Device-ID": deviceId(), "X-Device-Fingerprint": fingerprint }, body: JSON.stringify(payload) });
      if (!response.ok) throw new Error((await response.json()).message || "Booking could not be created.");
      const result = await response.json();
      setBooking({ ...result, date: draft.date, time: draft.time, email: draft.email });
    } catch (requestError) {
      setError(requestError.message?.includes("fetch") ? "The booking service is temporarily unavailable. Your meeting was not created." : requestError.message);
      setSubmitting(false);
      return;
    }
    localStorage.removeItem(DRAFT_KEY);
    setSubmitting(false); setStep(4);
  };

  return (
    <div className="app-shell">
      <header><Logo /><Progress current={step} /></header>
      <main className="booking-layout">
        <div className="form-column">
          {step === 0 && <DetailsStep draft={draft} update={update} error={error} verificationCode={verificationCode} setVerificationCode={setVerificationCode} verificationSent={verificationSent} emailVerified={emailVerified} resetVerification={resetVerification} loginWithGoogle={loginWithGoogle} loginWithYandex={loginWithYandex} socialBusy={socialBusy} authConfig={authConfig} onSocialAuth={onSocialAuth} setError={setError} />}
          {step === 1 && <DateStep draft={draft} update={update} bookedSlots={bookedSlots} />}
          {step === 2 && <CodesStep draft={draft} update={update} />}
          {step === 3 && <ConfirmStep draft={draft} submitting={submitting} error={error} />}
          {step === 4 && <DoneStep booking={booking} />}
          {step < 4 && <div className="actions">{step > 0 ? <button type="button" className="button secondary" onClick={() => { setStep(step - 1); setError(""); }}><ArrowLeft /> Back</button> : <span />}{step === 3 ? <button type="button" className="button primary" disabled={submitting} onClick={submit}>Confirm booking <Check /></button> : <button type="button" className="button primary" disabled={emailBusy} onClick={next}>{step === 0 && draft.authProvider === "email" ? (verificationSent ? "Verify email" : "Send code") : "Continue"} <ArrowRight /></button>}</div>}
        </div>
        <MeetingSummary draft={draft} />
      </main>
    </div>
  );
}

function AdminApp() {
  const [authenticated, setAuthenticated] = useState(sessionStorage.getItem("calendar-admin") === "yes");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [bookings, setBookings] = useState([]);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("Demo storage");
  const [adminError, setAdminError] = useState("");
  const [deletingId, setDeletingId] = useState("");

  useEffect(() => {
    if (!authenticated) return;
    fetch(`${API_URL}/admin/bookings`, { headers: { "X-Admin-Key": sessionStorage.getItem("calendar-admin-key") || "change-me" } })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((data) => { setBookings(data); setSource("MongoDB"); })
      .catch(() => { setBookings(localBookings()); setSource("Demo storage"); });
  }, [authenticated]);

  const login = async (event) => {
    event.preventDefault();
    setLoginError("");
    try {
      const response = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Login failed.");
      sessionStorage.setItem("calendar-admin", "yes");
      sessionStorage.setItem("calendar-admin-key", password);
      setAuthenticated(true);
    } catch (error) { setLoginError(error.message); }
  };
  const deleteBooking = async (bookingToDelete) => {
    if (!window.confirm(`Delete the meeting for ${bookingToDelete.firstName} ${bookingToDelete.lastName}? The time slot will become available again.`)) return;
    setDeletingId(bookingToDelete.id); setAdminError("");
    try {
      const response = await fetch(`${API_URL}/admin/bookings/${bookingToDelete.id}`, {
        method: "DELETE",
        headers: { "X-Admin-Key": sessionStorage.getItem("calendar-admin-key") || "" },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Booking could not be deleted.");
      setBookings((current) => current.filter((item) => item.id !== bookingToDelete.id));
    } catch (deleteError) {
      setAdminError(deleteError.message);
    } finally {
      setDeletingId("");
    }
  };
  const filtered = useMemo(() => bookings.filter((item) => `${item.firstName} ${item.lastName} ${item.email}`.toLowerCase().includes(query.toLowerCase())), [bookings, query]);
  if (!authenticated) return <div className="admin-login"><Logo /><form onSubmit={login}><span className="success-icon"><LockKey /></span><h1>Admin access</h1><p>Sign in to review meeting requests.</p><Field label="Username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Enter username" autoComplete="username" /><Field label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" autoComplete="current-password" />{loginError && <p className="form-error">{loginError}</p>}<button className="button primary">Open dashboard <ArrowRight /></button><a href="/">Return to booking</a></form></div>;

  return (
    <div className="admin-shell">
      <aside className="admin-nav"><Logo /><nav><a className="active"><CalendarBlank />Bookings</a><a><Users />Calendar</a><a><ShieldCheck />Settings</a></nav><a href="/" className="back-site"><ArrowLeft /> Booking site</a></aside>
      <main className="admin-main">
        <div className="admin-top"><div><div className="eyebrow">Meeting operations</div><h1>Bookings</h1><p>Review confirmed Microsoft Teams requests and participant details.</p></div><button className="icon-button" onClick={() => { sessionStorage.clear(); setAuthenticated(false); }}><SignOut /></button></div>
        <div className="stats"><Stat label="Total bookings" value={bookings.length} icon={<CalendarBlank />} /><Stat label="Upcoming" value={bookings.filter((b) => new Date(`${b.date}T${b.time}`) > new Date()).length} icon={<Clock />} /><Stat label="Teams links" value={bookings.filter((b) => b.meetLink).length} icon={<VideoCamera />} /></div>
        <div className="table-toolbar"><label><MagnifyingGlass /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or email" /></label><span className="source-badge">{source}</span></div>
        {adminError && <p className="form-error">{adminError}</p>}
        <div className="bookings-table"><div className="table-head"><span>Participant</span><span>Schedule</span><span>Codes</span><span>Status</span><span>Meeting</span><span>Actions</span></div>{filtered.map((item) => <div className="table-row" key={item.id || item.email}><span className="participant"><b>{initials(item.firstName, item.lastName)}</b><span><strong>{item.firstName} {item.lastName}</strong><small>{item.email}</small><small>IP: {item.ipAddress || "Not recorded"}</small></span></span><span><strong>{item.date ? formatDate(item.date).replace(/, \d{4}/, "") : item.startAt}</strong><small>{item.time || ""} · UTC+5</small></span><span className="mono codes-cell">{item.codes?.join(" ")}</span><span><b className="status">{item.status || "CONFIRMED"}</b></span><span><a className="meet-action" href={item.meetLink} target="_blank" rel="noreferrer"><VideoCamera /> Join</a></span><span><button type="button" className="delete-action" disabled={deletingId === item.id} onClick={() => deleteBooking(item)} aria-label={`Delete meeting for ${item.firstName} ${item.lastName}`}><Trash />{deletingId === item.id ? "Deleting" : "Delete"}</button></span></div>)}{!filtered.length && <div className="empty-state">No bookings found.</div>}</div>
      </main>
    </div>
  );
}

function Stat({ label, value, icon }) { return <div><span className="icon-tile">{icon}</span><p><small>{label}</small><strong>{value}</strong></p></div>; }

export function App() {
  return window.location.pathname.startsWith("/admin") ? <AdminApp /> : <BookingApp />;
}
