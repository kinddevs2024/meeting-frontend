import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import nodemailer from "nodemailer";
import crypto from "node:crypto";
import { MongoClient, ObjectId } from "mongodb";

const verificationCodes = new Map();
const yandexStates = new Map();
let mongoPromise;

async function bookingsCollection(env) {
  if (!env.MONGODB_URI) throw new Error("MONGODB_URI is not configured.");
  if (!mongoPromise) {
    mongoPromise = new MongoClient(env.MONGODB_URI).connect().then(async (client) => {
      const collection = client.db().collection("bookings");
      await Promise.all([
        collection.createIndex({ slot: 1 }, { unique: true, name: "unique_booking_slot" }),
        collection.createIndex({ normalizedEmail: 1 }, { unique: true, name: "unique_booking_email" }),
        collection.createIndex({ normalizedFullName: 1 }, { unique: true, name: "unique_booking_name" }),
        collection.createIndex({ deviceId: 1 }, { unique: true, name: "unique_booking_device" }),
        collection.createIndex({ ipAddress: 1 }, { unique: true, name: "unique_booking_ip" }),
        collection.createIndex({ deviceFingerprint: 1 }, { unique: true, sparse: true, name: "unique_booking_fingerprint" }),
      ]);
      return collection;
    });
  }
  return mongoPromise;
}

function clientIp(request) {
  const raw = String(request.headers["cf-connecting-ip"] || request.headers["x-real-ip"] || request.headers["x-forwarded-for"] || request.socket.remoteAddress || "unknown").split(",")[0].trim();
  return raw === "::1" || raw === "::ffff:127.0.0.1" ? "127.0.0.1" : raw.replace(/^::ffff:/, "");
}

function normalizeIdentity(value) {
  return String(value || "").normalize("NFKC").trim().toLocaleLowerCase("en-US").replace(/[\s\-_'’]+/g, " ").replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ");
}

function publicBooking(booking) {
  return {
    id: booking._id?.toString(), firstName: booking.firstName, lastName: booking.lastName,
    email: booking.email, authProvider: booking.authProvider, codes: booking.codes,
    date: booking.date, time: booking.time, startAt: booking.startAt, meetLink: booking.meetLink,
    status: booking.status, ipAddress: booking.ipAddress, createdAt: booking.createdAt,
  };
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 20_000) reject(new Error("Request is too large."));
    });
    request.on("end", () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error("Invalid JSON.")); }
    });
  });
}

function sendJson(response, status, data) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.end(JSON.stringify(data));
}

function secureEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function adminAuthorized(request, env) {
  return secureEqual(request.headers["x-admin-key"] || "", env.ADMIN_PASSWORD || "");
}

function localApiPlugin(env) {
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: Number(env.SMTP_PORT) === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });

  return {
    name: "calendar-local-api",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const requestUrl = new URL(request.url, "http://127.0.0.1:5173");
        try {
          if (request.method === "GET" && requestUrl.pathname === "/api/auth/config") {
            return sendJson(response, 200, {
              googleClientId: env.GOOGLE_CLIENT_ID,
              telegramBotUsername: "Edmission_bot",
            });
          }

          if (request.method === "GET" && requestUrl.pathname === "/api/bookings/slots") {
            const collection = await bookingsCollection(env);
            const rows = await collection.find({}, { projection: { _id: 0, slot: 1 } }).sort({ slot: 1 }).toArray();
            return sendJson(response, 200, rows.map((row) => row.slot));
          }

          if (request.method === "GET" && requestUrl.pathname === "/api/admin/bookings") {
            if (!adminAuthorized(request, env)) return sendJson(response, 401, { message: "Administrator access is required." });
            const collection = await bookingsCollection(env);
            const rows = await collection.find({}).sort({ startAt: 1 }).toArray();
            return sendJson(response, 200, rows.map(publicBooking));
          }

          if (request.method === "DELETE" && requestUrl.pathname.startsWith("/api/admin/bookings/")) {
            if (!adminAuthorized(request, env)) return sendJson(response, 401, { message: "Administrator access is required." });
            const id = requestUrl.pathname.split("/").pop();
            if (!ObjectId.isValid(id)) return sendJson(response, 400, { message: "Invalid booking identifier." });
            const collection = await bookingsCollection(env);
            const result = await collection.deleteOne({ _id: new ObjectId(id) });
            if (!result.deletedCount) return sendJson(response, 404, { message: "Booking was not found." });
            return sendJson(response, 200, { deleted: true });
          }

          if (request.method === "GET" && requestUrl.pathname === "/api/auth/yandex/start") {
            const state = crypto.randomUUID();
            yandexStates.set(state, Date.now() + 10 * 60_000);
            const redirectUri = env.YANDEX_REDIRECT_URI || "http://127.0.0.1:5173/api/auth/yandex/callback";
            const authorizationUrl = new URL("https://oauth.yandex.com/authorize");
            authorizationUrl.search = new URLSearchParams({ response_type: "code", client_id: env.YANDEX_CLIENT, redirect_uri: redirectUri, scope: "login:info login:email", state }).toString();
            response.statusCode = 302;
            response.setHeader("Location", authorizationUrl.toString());
            return response.end();
          }

          if (request.method === "GET" && requestUrl.pathname === "/api/auth/yandex/callback") {
            const code = requestUrl.searchParams.get("code");
            const state = requestUrl.searchParams.get("state");
            const validState = state && yandexStates.get(state) > Date.now();
            yandexStates.delete(state);
            if (!code || !validState) throw new Error(requestUrl.searchParams.get("error_description") || "Yandex authorization was rejected.");
            const tokenResponse = await fetch("https://oauth.yandex.com/token", {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: env.YANDEX_CLIENT, client_secret: env.YANDEX_CLIENT_SECRET }),
            });
            const token = await tokenResponse.json();
            if (!tokenResponse.ok) throw new Error(token.error_description || "Yandex token exchange failed.");
            const profileResponse = await fetch("https://login.yandex.ru/info?format=json", { headers: { Authorization: `OAuth ${token.access_token}` } });
            const profile = await profileResponse.json();
            if (!profileResponse.ok) throw new Error("Yandex profile request failed.");
            const names = String(profile.real_name || profile.display_name || "").trim().split(/\s+/);
            const payload = { provider: "yandex", email: profile.default_email, firstName: profile.first_name || names[0] || "", lastName: profile.last_name || names.slice(1).join(" ") || "" };
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            return response.end(`<script>window.opener.postMessage(${JSON.stringify(JSON.stringify(payload))}, window.location.origin);window.close();</script><p>Signed in. You can close this window.</p>`);
          }

          if (request.method !== "POST") return next();

          if (requestUrl.pathname === "/api/bookings/check-eligibility") {
            const data = await readJson(request);
            const normalizedEmail = String(data.email || "").trim().toLowerCase();
            const normalizedFirstName = normalizeIdentity(data.firstName);
            const normalizedLastName = normalizeIdentity(data.lastName);
            const normalizedFullName = `${normalizedFirstName} ${normalizedLastName}`.trim();
            const deviceId = String(request.headers["x-device-id"] || "").trim();
            const deviceFingerprint = String(request.headers["x-device-fingerprint"] || "").trim();
            const ipAddress = clientIp(request);
            const collection = await bookingsCollection(env);
            if (normalizedEmail && await collection.findOne({ normalizedEmail })) {
              return sendJson(response, 409, { message: "A meeting has already been booked with this email address. You cannot create another booking." });
            }
            if (normalizedFullName && await collection.findOne({ $or: [{ normalizedFullName }, { normalizedFirstName, normalizedLastName }] })) {
              return sendJson(response, 409, { message: "A meeting has already been booked with this full name. You cannot create another booking." });
            }
            if (deviceId && await collection.findOne({ deviceId })) {
              return sendJson(response, 409, { message: "A meeting has already been booked from this device. You cannot create another booking." });
            }
            if (deviceFingerprint && await collection.findOne({ deviceFingerprint })) {
              return sendJson(response, 409, { message: "A meeting has already been booked from this device. You cannot create another booking." });
            }
            if (await collection.findOne({ ipAddress })) {
              return sendJson(response, 409, { message: "A meeting has already been booked from this IP address. You cannot create another booking." });
            }
            return sendJson(response, 200, { eligible: true });
          }

          if (requestUrl.pathname === "/api/auth/telegram") {
            const user = await readJson(request);
            const hash = user.hash;
            const data = Object.entries(user).filter(([key, value]) => key !== "hash" && value !== undefined && value !== null).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join("\n");
            const secret = crypto.createHash("sha256").update(env.TELEGRAM_BOT_TOKEN).digest();
            const expected = crypto.createHmac("sha256", secret).update(data).digest("hex");
            if (!hash || !secureEqual(hash, expected) || Number(user.auth_date) < Math.floor(Date.now() / 1000) - 600) return sendJson(response, 401, { message: "Telegram authorization could not be verified." });
            return sendJson(response, 200, { provider: "telegram", firstName: user.first_name || "", lastName: user.last_name || "", email: `telegram-${user.id}@telegram.local` });
          }

          if (requestUrl.pathname === "/api/bookings") {
            const data = await readJson(request);
            const normalizedEmail = String(data.email || "").trim().toLowerCase();
            const normalizedFirstName = normalizeIdentity(data.firstName);
            const normalizedLastName = normalizeIdentity(data.lastName);
            const normalizedFullName = `${normalizedFirstName} ${normalizedLastName}`.trim();
            const slot = `${data.date || ""}T${data.time || ""}`;
            const deviceId = String(request.headers["x-device-id"] || "").trim();
            const deviceFingerprint = String(request.headers["x-device-fingerprint"] || "").trim();
            if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(slot)) return sendJson(response, 400, { message: "Choose a valid meeting time." });
            if (!/^\S+@\S+\.\S+$/.test(normalizedEmail) || !normalizedFullName.trim()) return sendJson(response, 400, { message: "Enter a valid name and email address." });
            if (!deviceId) return sendJson(response, 400, { message: "This browser could not be identified. Refresh the page and try again." });
            const booking = {
              firstName: String(data.firstName).trim(), lastName: String(data.lastName).trim(), email: String(data.email).trim(),
              normalizedEmail, normalizedFirstName, normalizedLastName, normalizedFullName, authProvider: data.authProvider || "email",
              codes: Array.isArray(data.codes) ? data.codes : [], date: data.date, time: data.time, slot, startAt: data.startAt,
              deviceId, deviceFingerprint, ipAddress: clientIp(request), meetLink: env.MICROSOFT_TEAMS_MEETING_URL || `https://teams.microsoft.com/l/meeting/new?subject=${encodeURIComponent(`Consultation with ${data.firstName} ${data.lastName}`)}`,
              status: "CONFIRMED", createdAt: new Date().toISOString(),
            };
            try {
              const collection = await bookingsCollection(env);
              const result = await collection.insertOne(booking);
              return sendJson(response, 201, publicBooking({ ...booking, _id: result.insertedId }));
            } catch (error) {
              if (error?.code !== 11000) throw error;
              const field = Object.keys(error.keyPattern || {})[0];
              const messages = {
                slot: "This one-hour time slot has already been booked. Choose another time.",
                normalizedEmail: "This email address already has a booking.",
                normalizedFullName: "This full name already has a booking.",
                deviceId: "A meeting has already been booked from this device.",
                deviceFingerprint: "A meeting has already been booked from this device.",
                ipAddress: "A meeting has already been booked from this IP address.",
              };
              return sendJson(response, 409, { message: messages[field] || "A duplicate booking was detected." });
            }
          }

          if (requestUrl.pathname === "/api/email/send-code") {
            if (env.EMAIL_ENABLED !== "true") return sendJson(response, 503, { message: "Email delivery is disabled." });
            const { email, firstName } = await readJson(request);
            if (!/^\S+@\S+\.\S+$/.test(email || "")) return sendJson(response, 400, { message: "Enter a valid email address." });
            const normalizedEmail = email.trim().toLowerCase();
            const previous = verificationCodes.get(normalizedEmail);
            if (previous?.lastSentAt > Date.now() - 60_000) return sendJson(response, 429, { message: "Please wait one minute before requesting another code." });
            const code = crypto.randomInt(100000, 1000000).toString();
            verificationCodes.set(normalizedEmail, { code, expiresAt: Date.now() + 10 * 60_000, lastSentAt: Date.now() });
            const delivery = await transporter.sendMail({
              from: `Meeting <${env.EMAIL_FROM || env.SMTP_USER}>`,
              to: normalizedEmail,
              subject: "Your Meeting verification code",
              text: `Hello ${firstName || "there"}, your verification code is ${code}. It expires in 10 minutes.`,
              html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:32px;color:#17211e"><h2>Confirm your email</h2><p>Hello ${String(firstName || "there").replace(/[<>]/g, "")},</p><p>Use this six-digit code to continue booking your meeting:</p><div style="font-size:34px;font-weight:700;letter-spacing:8px;color:#08734c;padding:20px 0">${code}</div><p style="color:#65706d">The code expires in 10 minutes. If you did not request it, ignore this email.</p></div>`,
            });
            if (!delivery.accepted?.map(String).some((address) => address.toLowerCase() === normalizedEmail)) {
              verificationCodes.delete(normalizedEmail);
              return sendJson(response, 502, { message: "The mail server did not accept this email address. Check the address and try again." });
            }
            return sendJson(response, 200, { sent: true, message: "The verification code was accepted by the mail server." });
          }

          if (requestUrl.pathname === "/api/email/verify-code") {
            const { email, code } = await readJson(request);
            const normalizedEmail = String(email || "").trim().toLowerCase();
            const record = verificationCodes.get(normalizedEmail);
            if (!record || record.expiresAt < Date.now() || !secureEqual(record.code, code || "")) return sendJson(response, 400, { message: "The code is invalid or has expired." });
            verificationCodes.delete(normalizedEmail);
            return sendJson(response, 200, { verified: true, verificationToken: crypto.randomUUID() });
          }

          if (requestUrl.pathname === "/api/admin/login") {
            const { username, password } = await readJson(request);
            if (!secureEqual(username || "", env.ADMIN_USERNAME || "admin") || !secureEqual(password || "", env.ADMIN_PASSWORD || "")) return sendJson(response, 401, { message: "Incorrect username or password." });
            return sendJson(response, 200, { authenticated: true });
          }
        } catch (error) {
          return sendJson(response, 500, { message: error.message || "Request failed." });
        }
        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    optimizeDeps: { include: ["react", "react-dom/client"] },
    server: { warmup: { clientFiles: ["./src/main.jsx"] } },
    plugins: [react(), localApiPlugin(env)],
  };
});
