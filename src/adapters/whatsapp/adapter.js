import { getWhatsAppJidKind, WHATSAPP_STATUS_JID } from "./jids.js";

export const WHATSAPP_EVENTS = Object.freeze({
  CONNECTION: "whatsapp.connection",
  PRIVATE_MESSAGE: "whatsapp.private-message",
  STATUS: "whatsapp.status"
});

function safeNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "bigint") {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
  }
  if (value && typeof value.toNumber === "function") {
    const number = value.toNumber();
    return Number.isFinite(number) ? number : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  return null;
}

function readMessageContent(message) {
  const content = message?.message;
  if (!content || typeof content !== "object") {
    return { messageType: "unknown", text: null };
  }

  const entry = Object.entries(content).find(([key, value]) =>
    key !== "messageContextInfo" && value !== undefined && value !== null
  );

  if (!entry) return { messageType: "unknown", text: null };

  const [messageType, body] = entry;
  if (typeof body === "string") {
    return { messageType, text: body };
  }

  const text = typeof body?.text === "string"
    ? body.text
    : typeof body?.caption === "string"
      ? body.caption
      : null;

  return { messageType, text };
}

function normalizeMessage(message, kind) {
  const key = message?.key ?? {};
  const content = readMessageContent(message);
  const remoteJid = key.remoteJid;
  const participant = key.participant;

  return {
    kind,
    messageId: typeof key.id === "string" ? key.id : null,
    chatJid: remoteJid,
    senderJid: typeof participant === "string" ? participant : remoteJid,
    timestamp: safeNumber(message?.messageTimestamp),
    messageType: content.messageType,
    text: content.text
  };
}

function readDisconnectCode(update) {
  return safeNumber(update?.lastDisconnect?.error?.output?.statusCode);
}

export class WhatsAppAdapter {
  #socket = null;
  #authState = null;
  #startPromise = null;
  #stopPromise = null;

  constructor({ socketFactory, authStore, eventBus, logger = null }) {
    if (typeof socketFactory !== "function") {
      throw new TypeError("socketFactory must be a function");
    }
    if (!authStore || typeof authStore.load !== "function" ||
        typeof authStore.saveCredentials !== "function") {
      throw new TypeError("authStore must implement load and saveCredentials");
    }
    if (!eventBus || typeof eventBus.emit !== "function") {
      throw new TypeError("eventBus must implement emit");
    }

    this.socketFactory = socketFactory;
    this.authStore = authStore;
    this.eventBus = eventBus;
    this.logger = logger;
  }

  async start() {
    if (this.#socket) return this;
    if (this.#startPromise) {
      await this.#startPromise;
      return this;
    }

    const pending = this.#open();
    this.#startPromise = pending;

    try {
      await pending;
      return this;
    } finally {
      if (this.#startPromise === pending) this.#startPromise = null;
    }
  }

  async #open() {
    const authState = await this.authStore.load();
    if (!authState || typeof authState !== "object" ||
        !authState.creds || !authState.keys) {
      throw new Error("Existing WhatsApp auth state is unavailable; connection refused.");
    }

    const socket = await this.socketFactory({
      auth: {
        creds: authState.creds,
        keys: authState.keys
      }
    });

    if (!socket || typeof socket.ev?.process !== "function" ||
        typeof socket.end !== "function") {
      try {
        await socket?.end?.();
      } catch {
        this.logger?.warn?.("Invalid WhatsApp socket could not be closed.");
      }
      throw new TypeError("Socket factory returned an invalid WhatsApp socket.");
    }

    this.#socket = socket;
    this.#authState = authState;

    try {
      socket.ev.process(async (events) => this.#processEvents(events));
    } catch {
      this.#socket = null;
      this.#authState = null;
      try {
        await socket.end();
      } catch {
        this.logger?.warn?.("WhatsApp socket cleanup failed.");
      }
      throw new Error("Could not attach WhatsApp event processing.");
    }
  }

  async #processEvents(events = {}) {
    if (events["creds.update"]) {
      try {
        await this.authStore.saveCredentials(
          this.#authState.creds,
          events["creds.update"]
        );
      } catch {
        this.logger?.error?.("WhatsApp credential persistence failed; closing transport.");
        await this.stop();
        return;
      }
    }

    const connectionUpdate = events["connection.update"];
    if (connectionUpdate?.connection === "open") {
      await this.#emit(WHATSAPP_EVENTS.CONNECTION, { state: "open" });
    } else if (connectionUpdate?.connection === "close") {
      const statusCode = readDisconnectCode(connectionUpdate);
      await this.#emit(WHATSAPP_EVENTS.CONNECTION, {
        state: "closed",
        ...(statusCode === null ? {} : { statusCode })
      });
    }

    const upsert = events["messages.upsert"];
    if (upsert?.type !== "notify" || !Array.isArray(upsert.messages)) return;

    for (const message of upsert.messages) {
      const remoteJid = message?.key?.remoteJid;
      const jidKind = getWhatsAppJidKind(remoteJid);

      if (remoteJid === WHATSAPP_STATUS_JID) {
        await this.#emit(
          WHATSAPP_EVENTS.STATUS,
          normalizeMessage(message, "status")
        );
        continue;
      }

      if (jidKind !== "private" || message?.key?.fromMe !== false) continue;

      await this.#emit(
        WHATSAPP_EVENTS.PRIVATE_MESSAGE,
        normalizeMessage(message, "private")
      );
    }
  }

  async #emit(eventName, payload) {
    try {
      await this.eventBus.emit(eventName, payload);
    } catch {
      this.logger?.error?.("A WhatsApp event handler failed.");
    }
  }

  async sendText(jid, text) {
    if (getWhatsAppJidKind(jid) !== "private") {
      throw new TypeError("Private text messages require a direct phone-number or LID JID.");
    }
    if (typeof text !== "string" || text.trim() === "") {
      throw new TypeError("Message text must be a non-empty string.");
    }
    if (!this.#socket || typeof this.#socket.sendMessage !== "function") {
      throw new Error("WhatsApp transport is not started.");
    }

    const result = await this.#socket.sendMessage(jid, { text });
    return typeof result?.key?.id === "string" ? result.key.id : null;
  }

  async stop() {
    if (this.#stopPromise) return this.#stopPromise;

    const pending = (async () => {
      if (this.#startPromise) {
        try {
          await this.#startPromise;
        } catch {
          return;
        }
      }

      const socket = this.#socket;
      if (!socket) return;

      this.#socket = null;
      this.#authState = null;

      try {
        await socket.end();
      } catch {
        this.logger?.warn?.("WhatsApp transport close reported an error.");
      }
    })();

    this.#stopPromise = pending;
    try {
      await pending;
    } finally {
      if (this.#stopPromise === pending) this.#stopPromise = null;
    }
  }
}
