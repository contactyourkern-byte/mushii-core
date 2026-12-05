import { homedir } from "node:os";
import { join } from "node:path";
import { EventBus } from "../core/event-bus.js";
import { EncryptedWhatsAppAuthStore } from "../adapters/whatsapp/encrypted-auth-store.js";
import { WhatsAppAdapter } from "../adapters/whatsapp/adapter.js";
import {
  createBaileysSocket,
  initAuthCreds
} from "../adapters/whatsapp/baileys-socket-factory.js";
import { WhatsAppPairingManager } from "./pairing-manager.js";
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
const port = Number(process.env.PORT || process.env.MUSHII_API_PORT || "8787");

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new TypeError("PORT or MUSHII_API_PORT must be an integer between 1 and 65535.");
}

const authStore = new EncryptedWhatsAppAuthStore({
  directory: process.env.WHATSAPP_AUTH_DIR || join(homedir(), ".local", "share", "mushii", "auth"),
  encryptionKey: requiredEnv("MUSHII_AUTH_ENCRYPTION_KEY")
});

const pairingManager = new WhatsAppPairingManager({
  authStore,
  createInitialCredentials: initAuthCreds,
  createTransport: () => {
    const eventBus = new EventBus();
    const adapter = new WhatsAppAdapter({
      socketFactory: createBaileysSocket,
      authStore,
      eventBus,
      logger: {
        warn: (message) => console.warn("[MUSHII WhatsApp] " + message),
        error: (message) => console.error("[MUSHII WhatsApp] " + message)
      }
    });
    return { adapter, eventBus };
  }
});

// Validate public origin and owner authentication before opening a WhatsApp socket.
const ownerToken = requiredEnv("MUSHII_OWNER_TOKEN", 32);
const portalOrigin = requiredEnv("MUSHII_PORTAL_ORIGIN");
const server = createSessionPortalServer({
  ownerToken,
  portalOrigin,
  pairingManager
});

await pairingManager.start();

server.listen(port, host, () => {
  console.info("[MUSHII Portal] Private API listening on " + host + ":" + port);
  console.info("[MUSHII Portal] WhatsApp auth vault is encrypted and stored in the configured private auth directory.");
  console.info("[MUSHII Portal] No phone numbers, pairing codes, owner tokens or auth data are logged.");
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info("[MUSHII Portal] Shutdown requested (" + signal + ").");
  await new Promise((resolve) => server.close(resolve));
  await pairingManager.stop();
  process.exitCode = 0;
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
