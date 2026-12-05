import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { EventBus } from "../../core/event-bus.js";
import { EncryptedWhatsAppAuthStore } from "./encrypted-auth-store.js";
import { WhatsAppAdapter } from "./adapter.js";
import {
  createBaileysSocket,
  initAuthCreds
} from "./baileys-socket-factory.js";

function requiredEncryptionKey() {
  const value = process.env.MUSHII_AUTH_ENCRYPTION_KEY;
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(
      "MUSHII_AUTH_ENCRYPTION_KEY is missing. Add a private 32-byte base64 key to .env before pairing."
    );
  }
  return value;
}

async function readOwnerNumber() {
  const configured = process.env.MUSHII_OWNER_NUMBER;
  if (configured) return configured;

  const readline = createInterface({ input: stdin, output: stdout });
  try {
    return (await readline.question(
      "Enter your WhatsApp number with country code (digits only, no +): "
    )).trim();
  } finally {
    readline.close();
  }
}

function waitForShutdownSignal() {
  return new Promise((resolve) => {
    process.once("SIGINT", () => resolve("SIGINT"));
    process.once("SIGTERM", () => resolve("SIGTERM"));
  });
}

async function main() {
  const authStore = new EncryptedWhatsAppAuthStore({
    directory: process.env.WHATSAPP_AUTH_DIR || "./data/auth",
    encryptionKey: requiredEncryptionKey()
  });
  const eventBus = new EventBus();
  const adapter = new WhatsAppAdapter({
    socketFactory: createBaileysSocket,
    authStore,
    eventBus,
    logger: {
      warn: (message) => process.stderr.write(message + "\n"),
      error: (message) => process.stderr.write(message + "\n")
    }
  });

  const existing = await authStore.load();
  const ownerNumber = existing?.creds?.registered === true
    ? null
    : await readOwnerNumber();
  const shutdownSignal = waitForShutdownSignal();

  const connectionTask = (async () => {
    if (existing?.creds?.registered === true) {
      process.stdout.write("Existing encrypted WhatsApp session found. Reconnecting...\n");
      await adapter.start();
    } else {
      const code = await adapter.pair(ownerNumber, {
        createInitialCredentials: initAuthCreds,
        timeoutMs: 90_000
      });

      // This is intentionally printed only to the local Termux terminal.
      // Never send the pairing code to GitHub Pages, logs or a public API.
      process.stdout.write("\nMUSHII WhatsApp pairing code: " + code + "\n");
      process.stdout.write("On your phone: WhatsApp → Linked devices → Link a device → Link with phone number instead.\n");
      process.stdout.write("Enter the pairing code shown above. Do not share it with anyone.\n\n");
    }

    await adapter.waitForConnection({ timeoutMs: 180_000 });
    process.stdout.write("🌱 MUSHII: WhatsApp connection established. Encrypted auth state saved locally.\n");
    process.stdout.write("Transport-only mode: private command replies and Status automations are not enabled yet.\n");
  })();

  try {
    const result = await Promise.race([
      connectionTask.then(() => "connected"),
      shutdownSignal
    ]);

    if (result !== "connected") {
      process.stdout.write("Shutdown requested (" + result + "). Preserving the encrypted WhatsApp session.\n");
      return;
    }

    await shutdownSignal;
    process.stdout.write("Shutdown requested. Closing the socket without logging out or deleting auth.\n");
  } finally {
    await adapter.stop();
  }
}

main().catch((error) => {
  process.stderr.write("MUSHII WhatsApp setup failed: " + (error?.message || "Unexpected error.") + "\n");
  process.exitCode = 1;
});
