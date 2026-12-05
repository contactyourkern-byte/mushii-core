import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const MAX_BODY_BYTES = 4 * 1024;
const WINDOW_MS = 60_000;
const GLOBAL_REQUEST_LIMIT = 120;
const PAIRING_REQUEST_LIMIT = 4;
const PAIRING_WINDOW_MS = 15 * 60_000;

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(response, status, payload, extraHeaders = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    Pragma: "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    ...extraHeaders
  });
  response.end(JSON.stringify(payload));
}

function isOwnerAuthorized(request, ownerToken) {
  const header = request.headers.authorization || "";
  const match = /^Bearer ([A-Za-z0-9_-]{32,})$/.exec(header);
  if (!match) return false;

  const supplied = Buffer.from(match[1], "utf8");
  const expected = Buffer.from(ownerToken, "utf8");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function createLimiter({ limit, windowMs }) {
  const buckets = new Map();

  return {
    allow(key, now = Date.now()) {
      const current = buckets.get(key);
      if (!current || now - current.startedAt >= windowMs) {
        buckets.set(key, { startedAt: now, count: 1 });
        return true;
      }
      if (current.count >= limit) return false;
      current.count += 1;
      return true;
    }
  };
}

async function readJson(request) {
  const contentType = request.headers["content-type"] || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "JSON_REQUIRED", "Send the request as application/json.");
  }

  const chunks = [];
  let byteCount = 0;
  for await (const chunk of request) {
    byteCount += chunk.length;
    if (byteCount > MAX_BODY_BYTES) {
      throw new HttpError(413, "BODY_TOO_LARGE", "The request body is too large.");
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "INVALID_JSON", "The request body must contain valid JSON.");
  }
}

function isValidPhoneNumber(value) {
  return typeof value === "string" && /^[1-9]\d{7,14}$/.test(value);
}

function validateOptions(options) {
  if (!options || typeof options !== "object") {
    throw new TypeError("Session Portal server options are required.");
  }
  if (typeof options.ownerToken !== "string" || options.ownerToken.length < 32) {
    throw new TypeError("MUSHII_OWNER_TOKEN must contain at least 32 characters.");
  }
  if (typeof options.portalOrigin !== "string" || options.portalOrigin.length === 0) {
    throw new TypeError("MUSHII_PORTAL_ORIGIN must be configured.");
  }
  if (options.pairingManager !== undefined && options.pairingManager !== null) {
    const manager = options.pairingManager;
    if (
      typeof manager.createAttempt !== "function" ||
      typeof manager.getAttempt !== "function" ||
      typeof manager.cancelAttempt !== "function" ||
      typeof manager.getSessionStatus !== "function" ||
      typeof manager.getActiveAttempt !== "function"
    ) {
      throw new TypeError("pairingManager does not implement the required Session Portal contract.");
    }
  }

  let origin;
  try {
    origin = new URL(options.portalOrigin);
  } catch {
    throw new TypeError("MUSHII_PORTAL_ORIGIN must be a valid origin.");
  }
  if (origin.origin !== options.portalOrigin || !["https:", "http:"].includes(origin.protocol)) {
    throw new TypeError("MUSHII_PORTAL_ORIGIN must be an origin without a path.");
  }
  if (origin.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(origin.hostname)) {
    throw new TypeError("MUSHII_PORTAL_ORIGIN must use HTTPS outside localhost.");
  }

  return {
    ownerToken: options.ownerToken,
    portalOrigin: origin.origin,
    pairingManager: options.pairingManager || null
  };
}

function sendManagerError(response, error, corsHeaders) {
  const knownErrors = {
    INVALID_PHONE_NUMBER: [400, "Use an international phone number with 8 to 15 digits."],
    PAIRING_SERVICE_NOT_STARTED: [503, "The private pairing service is not ready."],
    SESSION_ALREADY_CONNECTED: [409, "MUSHII is already connected to WhatsApp."],
    PAIRING_IN_PROGRESS: [409, "A pairing attempt is already active."],
    SESSION_ALREADY_REGISTERED: [409, "A WhatsApp session already exists. Reconnect it instead of pairing again."],
    PAIRING_FAILED: [502, "WhatsApp could not issue a pairing code. Check the number and backend connectivity, then try again."]
  };
  const selected = knownErrors[error?.code] || [502, "The pairing request could not be completed."];
  const code = Object.hasOwn(knownErrors, error?.code) ? error.code : "PAIRING_FAILED";
  sendJson(response, selected[0], {
    error: { code, message: selected[1] }
  }, corsHeaders);
}

export function createSessionPortalServer(options) {
  const config = validateOptions(options);
  const globalLimiter = createLimiter({ limit: GLOBAL_REQUEST_LIMIT, windowMs: WINDOW_MS });
  const pairingLimiter = createLimiter({ limit: PAIRING_REQUEST_LIMIT, windowMs: PAIRING_WINDOW_MS });

  return createServer(async (request, response) => {
    const origin = request.headers.origin;
    const corsHeaders = origin === config.portalOrigin
      ? {
          "Access-Control-Allow-Origin": config.portalOrigin,
          "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Max-Age": "600",
          Vary: "Origin"
        }
      : {};

    if (origin && origin !== config.portalOrigin) {
      sendJson(response, 403, { error: { code: "ORIGIN_NOT_ALLOWED", message: "This website is not allowed to access the Session Portal API." } });
      return;
    }

    if (request.method === "OPTIONS") {
      if (!origin || origin !== config.portalOrigin) {
        sendJson(response, 403, { error: { code: "ORIGIN_NOT_ALLOWED", message: "A valid portal Origin is required." } });
        return;
      }
      response.writeHead(204, {
        ...corsHeaders,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      });
      response.end();
      return;
    }

    const clientKey = request.socket.remoteAddress || "unknown";
    if (!globalLimiter.allow(clientKey)) {
      sendJson(response, 429, { error: { code: "RATE_LIMITED", message: "Too many requests. Try again later." } }, corsHeaders);
      return;
    }

    let pathname;
    try {
      pathname = new URL(request.url || "/", "http://127.0.0.1").pathname;
    } catch {
      sendJson(response, 400, { error: { code: "INVALID_URL", message: "The request URL is invalid." } });
      return;
    }

    if (request.method === "GET" && pathname === "/api/v1/health") {
      const ready = Boolean(config.pairingManager);
      const session = ready ? config.pairingManager.getSessionStatus() : { state: "not_ready", paired: false };
      sendJson(response, 200, {
        ok: true,
        service: "mushii-session-portal",
        pairing: {
          enabled: ready,
          status: ready ? "ready" : "not_ready",
          session: session.state
        }
      }, corsHeaders);
      return;
    }

    if (request.method === "GET" && pathname === "/api/v1/session") {
      if (!isOwnerAuthorized(request, config.ownerToken)) {
        sendJson(response, 401, { error: { code: "OWNER_AUTH_REQUIRED", message: "Owner authentication is required." } }, corsHeaders);
        return;
      }
      if (!config.pairingManager) {
        sendJson(response, 503, { error: { code: "PAIRING_NOT_READY", message: "The private pairing service is not enabled." } }, corsHeaders);
        return;
      }
      sendJson(response, 200, {
        session: config.pairingManager.getSessionStatus(),
        activeAttempt: config.pairingManager.getActiveAttempt()
      }, corsHeaders);
      return;
    }

    if (pathname === "/api/v1/pairing-attempts" && request.method === "POST") {
      if (!isOwnerAuthorized(request, config.ownerToken)) {
        sendJson(response, 401, { error: { code: "OWNER_AUTH_REQUIRED", message: "Owner authentication is required." } }, corsHeaders);
        return;
      }
      if (!pairingLimiter.allow(clientKey)) {
        sendJson(response, 429, { error: { code: "PAIRING_RATE_LIMITED", message: "Too many pairing requests. Try again later." } }, corsHeaders);
        return;
      }

      try {
        const body = await readJson(request);
        if (!isValidPhoneNumber(body?.phoneNumber)) {
          sendJson(response, 400, { error: { code: "INVALID_PHONE_NUMBER", message: "Use an international phone number containing 8 to 15 digits, without spaces or symbols." } }, corsHeaders);
          return;
        }
        if (!config.pairingManager) {
          sendJson(response, 503, { error: { code: "PAIRING_NOT_READY", message: "The private pairing service is not enabled. No WhatsApp session was created." } }, corsHeaders);
          return;
        }
        const attempt = await config.pairingManager.createAttempt(body.phoneNumber);
        sendJson(response, 201, { attempt }, corsHeaders);
      } catch (error) {
        if (error instanceof HttpError) {
          sendJson(response, error.status, { error: { code: error.code, message: error.message } }, corsHeaders);
        } else {
          sendManagerError(response, error, corsHeaders);
        }
      }
      return;
    }

    const attemptMatch = /^\/api\/v1\/pairing-attempts\/([a-f0-9-]{36})$/.exec(pathname);
    if (attemptMatch && ["GET", "DELETE"].includes(request.method)) {
      if (!isOwnerAuthorized(request, config.ownerToken)) {
        sendJson(response, 401, { error: { code: "OWNER_AUTH_REQUIRED", message: "Owner authentication is required." } }, corsHeaders);
        return;
      }
      if (!config.pairingManager) {
        sendJson(response, 503, { error: { code: "PAIRING_NOT_READY", message: "The private pairing service is not enabled." } }, corsHeaders);
        return;
      }

      const attemptId = attemptMatch[1];
      if (request.method === "GET") {
        const attempt = config.pairingManager.getAttempt(attemptId);
        if (!attempt) {
          sendJson(response, 404, { error: { code: "ATTEMPT_NOT_FOUND", message: "No pairing attempt exists for this ID." } }, corsHeaders);
          return;
        }
        sendJson(response, 200, { attempt }, corsHeaders);
        return;
      }

      try {
        const attempt = await config.pairingManager.cancelAttempt(attemptId);
        if (!attempt) {
          sendJson(response, 404, { error: { code: "ATTEMPT_NOT_FOUND", message: "No pairing attempt exists for this ID." } }, corsHeaders);
          return;
        }
        sendJson(response, 200, { attempt }, corsHeaders);
      } catch {
        sendJson(response, 502, { error: { code: "CANCEL_FAILED", message: "The pairing attempt could not be cancelled." } }, corsHeaders);
      }
      return;
    }

    sendJson(response, 404, { error: { code: "NOT_FOUND", message: "The requested API endpoint does not exist." } }, corsHeaders);
  });
}
