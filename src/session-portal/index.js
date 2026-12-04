import { createSessionPortalServer } from "./server.js";

function requiredEnv(name, minimumLength = 1) {
  const value = process.env[name] || "";
  if (value.length < minimumLength) {
    const lengthMessage = minimumLength > 1 ? " with at least " + minimumLength + " characters" : "";
    throw new Error(name + " must be configured" + lengthMessage + ".");
  }
  return value;
}

const host = process.env.MUSHII_API_HOST || "127.0.0.1";
const port = Number(process.env.MUSHII_API_PORT || "8787");

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new TypeError("MUSHII_API_PORT must be an integer between 1 and 65535.");
}

const server = createSessionPortalServer({
  ownerToken: requiredEnv("MUSHII_OWNER_TOKEN", 32),
  portalOrigin: requiredEnv("MUSHII_PORTAL_ORIGIN")
});

server.listen(port, host, () => {
  // Deliberately do not log tokens, phone numbers, request bodies or auth data.
  console.info("[MUSHII Portal] API listening on " + host + ":" + port);
  console.info("[MUSHII Portal] Pairing remains disabled until the WhatsApp adapter is ready.");
});

function shutdown(signal) {
  console.info("[MUSHII Portal] Shutdown requested (" + signal + ").");
  server.close((error) => {
    if (error) {
      console.error("[MUSHII Portal] Shutdown failed.");
      process.exitCode = 1;
      return;
    }
    process.exitCode = 0;
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
