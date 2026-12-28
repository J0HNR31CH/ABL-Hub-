const COOKIE_NAME = "__Host-abl_commissioner";
const SESSION_SECONDS = 8 * 60 * 60;

function base64UrlEncodeBytes(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlEncodeText(value) {
  return base64UrlEncodeBytes(new TextEncoder().encode(value));
}

function base64UrlDecodeText(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function hmac(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))
  );
}

async function constantTimeTextEqual(left, right) {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right))
  ]);
  const aa = new Uint8Array(a);
  const bb = new Uint8Array(b);
  let difference = 0;
  for (let i = 0; i < aa.length; i++) difference |= aa[i] ^ bb[i];
  return difference === 0;
}

async function createSession(secret) {
  const payload = base64UrlEncodeText(JSON.stringify({
    role: "commissioner",
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
  }));
  const signature = base64UrlEncodeBytes(await hmac(payload, secret));
  return payload + "." + signature;
}

async function verifySession(token, secret) {
  if (!token || !secret) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    const signatureBytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signatureBytes,
      new TextEncoder().encode(parts[0])
    );
    if (!valid) return false;
    const payload = JSON.parse(base64UrlDecodeText(parts[0]));
    return payload.role === "commissioner" &&
      Number.isFinite(payload.exp) &&
      payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function getCookie(request, name) {
  const cookieHeader = request.headers.get("Cookie") || "";
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return "";
}

function securityHeaders(extra = {}) {
  return {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    ...extra
  };
}

function loginPage(message = "") {
  const safeMessage = message
    ? '<p class="message" role="alert">' + message + "</p>"
    : "";
  return new Response(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ABL Commissioner Login</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#080b10;color:#f5f7fa;font:16px system-ui,sans-serif;padding:20px}
main{width:min(100%,390px);background:#111722;border:1px solid #283344;border-radius:16px;padding:28px}
h1{font-size:22px;margin:0 0 8px}p{color:#aab5c5;line-height:1.5}label{display:block;margin:22px 0 8px;font-size:14px}
input{width:100%;padding:14px;border:1px solid #3b4658;border-radius:9px;background:#080d15;color:white;font:inherit}
button{width:100%;margin-top:16px;padding:14px;border:0;border-radius:9px;background:#f28c28;color:#111;font-weight:700;font-size:15px}
.message{color:#ffb4a9}.hint{font-size:12px;margin-top:18px}
</style>
</head>
<body><main>
<h1>ABL Commissioner Access</h1>
<p>Sign in to open the private Commissioner Dashboard.</p>
${safeMessage}
<form method="post" action="/commissioner-login">
<label for="password">Commissioner password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit">SIGN IN</button>
</form>
<p class="hint">Access is restricted. Do not share your password.</p>
</main></body></html>`, {
    status: message ? 401 : 200,
    headers: securityHeaders({ "Content-Type": "text/html; charset=utf-8" })
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/commissioner-login") {
      if (request.method === "GET") return loginPage();
      if (request.method !== "POST") {
        return new Response("Method not allowed", { status: 405 });
      }

      if (request.headers.get("Origin") !== url.origin) {
        return new Response("Forbidden", { status: 403 });
      }
      if (!env.COMMISSIONER_PASSWORD || !env.SESSION_SECRET ||
          env.SESSION_SECRET.length < 32) {
        return new Response("Commissioner login is not configured yet.", {
          status: 503,
          headers: securityHeaders({ "Content-Type": "text/plain; charset=utf-8" })
        });
      }

      let form;
      try {
        form = await request.formData();
      } catch {
        return loginPage("Invalid sign-in request.");
      }
      const supplied = String(form.get("password") || "");
      if (!(await constantTimeTextEqual(supplied, env.COMMISSIONER_PASSWORD))) {
        return loginPage("Password not accepted.");
      }

      const token = await createSession(env.SESSION_SECRET);
      return new Response(null, {
        status: 303,
        headers: securityHeaders({
          Location: "/commissioner.html",
          "Set-Cookie": `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`
        })
      });
    }

    if (path === "/commissioner-logout") {
      if (request.method !== "POST" || request.headers.get("Origin") !== url.origin) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response(null, {
        status: 303,
        headers: securityHeaders({
          Location: "/commissioner-login",
          "Set-Cookie": `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`
        })
      });
    }

    const protectedPath = path === "/commissioner.html" ||
      path === "/api/commissioner" ||
      path.startsWith("/api/commissioner/");

    if (protectedPath) {
      const authenticated = await verifySession(
        getCookie(request, COOKIE_NAME),
        env.SESSION_SECRET
      );
      if (!authenticated) {
        if (path.startsWith("/api/")) {
          return new Response("Unauthorized", {
            status: 401,
            headers: securityHeaders({ "Content-Type": "text/plain; charset=utf-8" })
          });
        }
        return Response.redirect(new URL("/commissioner-login", url), 302);
      }
      if (path.startsWith("/api/")) {
        return new Response("Not found", {
          status: 404,
          headers: securityHeaders({ "Content-Type": "text/plain; charset=utf-8" })
        });
      }
    }

    const assetResponse = await env.ASSETS.fetch(request);
    if (path === "/commissioner.html") {
      const headers = new Headers(assetResponse.headers);
      headers.set("Cache-Control", "private, no-store");
      headers.set("X-Content-Type-Options", "nosniff");
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers
      });
    }
    return assetResponse;
  }
};
