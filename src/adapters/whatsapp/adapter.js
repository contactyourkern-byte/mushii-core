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

function safePairingErrorSummary(error, phoneNumber) {
  const parts = [];
  const name = typeof error?.name === "string" &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : null;
  const code = typeof error?.code === "string" &&
    /^[A-Za-z0-9_.:-]{1,48}$/.test(error.code)
    ? error.code
    : null;
  const statusCode = safeNumber(error?.output?.statusCode ?? error?.statusCode);

  if (name) parts.push("name=" + name);
  if (code) parts.push("code=" + code);
  if (statusCode !== null && Number.isInteger(statusCode)) {
    parts.push("status=" + statusCode);
  }

  if (typeof error?.message === "string" && error.message.length > 0) {
    const message = (phoneNumber
      ? error.message.replaceAll(phoneNumber, "[redacted-phone]")
      : error.message)
      .replace(/\b[\w.+-]+@(s\.whatsapp\.net|lid|g\.us|newsletter)\b/gi, "[redacted-jid]")
      .replace(/\b\d{8,15}\b/g, "[redacted-number]")
      .replace(/\b[A-Za-z0-9_-]{24,}\b/g, "[redacted-value]")
      .replace(/\b(token|secret|key|password|authorization)\s*[:=]\s*\S+/gi, "$1=[redacted]")
      .replace(/[\r\n\t]+/g, " ")
      .slice(0, 160);
    if (message) parts.push("message=" + message);
  }

  return parts.join("; ") || "no safe error details available";
}

function validPhoneNumber(value) {
  return typeof value === "string" && /^\d{8,15}$/.test(value);
}

function validAuthState(value) {
  return value !== null && typeof value === "object" &&
    value.creds && typeof value.creds === "object" &&
    value.keys && typeof value.keys === "object";
}

export class WhatsAppAdapter {
  #socket = null;
  #authState = null;
  #startPromise = null;
  #stopPromise = null;
  #pairingRequest = null;
  #connectionState = "idle";
  #hasConnectionUpdate = false;

  constructor({
    socketFactory,
    authStore,
    eventBus,
    logger = null,
    pairingCodeRequestDelayMs = 5_000
  }) {
    if (
      !Number.isInteger(pairingCodeRequestDelayMs) ||
      pairingCodeRequestDelayMs < 0 ||
      pairingCodeRequestDelayMs > 30_000
    ) {
      throw new RangeError("pairingCodeRequestDelayMs must be between 0 and 30000 milliseconds.");
    }
    if (typeof socketFactory !== "function") {
      throw new TypeError("socketFactory must be a function");
    }
    if (!authStore || typeof authStore.load !== "function" ||
        typeof authStore.saveCredentials !== "function") {
      throw new TypeError("authStore must implement load and saveCredentials");
    }
    if (!eventBus || typeof eventBus.emit !== "function" ||
        typeof eventBus.on !== "function") {
      throw new TypeError("eventBus must implement on and emit");
    }

    this.socketFactory = socketFactory;
    this.authStore = authStore;
    this.eventBus = eventBus;
    this.logger = logger;
    this.pairingCodeRequestDelayMs = pairingCodeRequestDelayMs;
  }

  get connectionState() {
    return this.#connectionState;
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

  // Starts a first-time, owner-initiated pairing flow. The caller supplies
  // Baileys initAuthCreds so the adapter remains testable without live auth.
  async pair(phoneNumber, {
    createInitialCredentials,
    timeoutMs = 60_000
  } = {}) {
    if (!validPhoneNumber(phoneNumber)) {
      throw new TypeError("Pairing phone number must contain 8 to 15 digits, including country code, without a plus sign or spaces.");
    }
    if (typeof createInitialCredentials !== "function") {
      throw new TypeError("createInitialCredentials must be provided for explicit first-time pairing.");
    }
    if (typeof this.authStore.initialize !== "function") {
      throw new TypeError("authStore must implement explicit initialize() before pairing.");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 10_000 || timeoutMs > 180_000) {
      throw new RangeError("Pairing timeout must be between 10000 and 180000 milliseconds.");
    }
    if (this.#socket || this.#startPromise || this.#pairingRequest) {
      throw new Error("WhatsApp transport is already starting or running.");
    }

    let authState = await this.authStore.load();
    if (authState?.creds?.registered === true) {
      throw new Error("WhatsApp is already paired. Use start() to reconnect instead of requesting a new pairing code.");
    }
    if (!authState) {
      const credentials = await createInitialCredentials();
      if (!credentials || typeof credentials !== "object" || Array.isArray(credentials)) {
        throw new TypeError("Initial WhatsApp credentials factory returned an invalid value.");
      }
      authState = await this.authStore.initialize(credentials);
    }
    if (!validAuthState(authState) || authState.creds.registered !== false) {
      throw new Error("A valid unregistered WhatsApp auth state is required for pairing.");
    }

    let resolveCode;
    let rejectCode;
    const codePromise = new Promise((resolve, reject) => {
      resolveCode = resolve;
      rejectCode = reject;
    });
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("WhatsApp pairing code was not received before the timeout. No code was generated."));
      }, timeoutMs);
    });

    const request = {
      phoneNumber,
      requested: false,
      resolve: resolveCode,
      reject: rejectCode
    };
    this.#pairingRequest = request;

    // Attach the rejection path before opening the socket; Baileys can emit
    // connection updates as soon as its event processor is attached.
    const pairingResult = Promise.race([codePromise, timeoutPromise]);

    try {
      const pending = this.#openAuthState(authState);
      this.#startPromise = pending;
      try {
        await pending;
      } finally {
        if (this.#startPromise === pending) this.#startPromise = null;
      }

      // Baileys can close the socket when the pairing IQ is sent immediately
      // after socket construction. Allow its WebSocket startup to settle first.
      if (this.pairingCodeRequestDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.pairingCodeRequestDelayMs));
      }
      if (this.#connectionState === "closed") {
        throw new Error("WhatsApp transport closed before the pairing-code request could be sent.");
      }

      await this.#requestPendingPairingCode();
      return await pairingResult;
    } catch (error) {
      if (request.requested) request.reject(error);
      await this.stop();
      throw error;
    } finally {
      clearTimeout(timer);
      if (this.#pairingRequest === request) this.#pairingRequest = null;
    }
  }

  async waitForConnection({ timeoutMs = 180_000 } = {}) {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 600_000) {
      throw new RangeError("Connection timeout must be between 1000 and 600000 milliseconds.");
    }
    if (this.#connectionState === "open") return true;
    if (!this.#socket) {
      throw new Error("WhatsApp transport is not started.");
    }
    if (this.#hasConnectionUpdate && this.#connectionState === "closed") {
      throw new Error("WhatsApp transport closed before a connection was established.");
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        if (error) reject(error);
        else resolve(value);
      };

      const unsubscribe = this.eventBus.on(WHATSAPP_EVENTS.CONNECTION, (event) => {
        if (event?.state === "open") {
          finish(null, true);
        } else if (event?.state === "closed") {
          finish(new Error("WhatsApp transport closed before a connection was established."));
        }
      });
      const timer = setTimeout(() => {
        finish(new Error("WhatsApp connection was not established before the timeout."));
      }, timeoutMs);

      // Re-check after subscribing so an open event cannot be missed between
      // the first state check and listener registration.
      if (this.#connectionState === "open") finish(null, true);
      else if (this.#hasConnectionUpdate && this.#connectionState === "closed") {
        finish(new Error("WhatsApp transport closed before a connection was established."));
      }
    });
  }

  async #open() {
    const authState = await this.authStore.load();
    if (!validAuthState(authState) || authState.creds.registered !== true) {
      throw new Error("A registered WhatsApp auth state is unavailable; connection refused.");
    }
    return this.#openAuthState(authState);
  }

  async #openAuthState(authState) {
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
    this.#connectionState = "connecting";
    this.#hasConnectionUpdate = false;

    try {
      socket.ev.process(async (events) => this.#processEvents(events));
    } catch {
      this.#socket = null;
      this.#authState = null;
      this.#connectionState = "closed";
      try {
        await socket.end();
      } catch {
        this.logger?.warn?.("WhatsApp socket cleanup failed.");
      }
      throw new Error("Could not attach WhatsApp event processing.");
    }
  }

  async #requestPendingPairingCode() {
    const request = this.#pairingRequest;
    if (!request || request.requested) return;
    request.requested = true;

    try {
      if (!this.#socket || typeof this.#socket.requestPairingCode !== "function") {
        throw new Error("Pairing-code API is unavailable.");
      }
      const code = await this.#socket.requestPairingCode(request.phoneNumber);
      if (typeof code !== "string" || code.trim() === "" || code.length > 32) {
        throw new Error("Pairing-code response was invalid.");
      }
      request.resolve(code);
    } catch (error) {
      try {
        this.logger?.warn?.(
          "Baileys pairing-code request failed: " +
          safePairingErrorSummary(error, request.phoneNumber)
        );
      } catch {
        // Diagnostics must never interrupt pairing cleanup.
      }
      request.reject(new Error("WhatsApp could not issue a pairing code. Check the phone number and connection, then retry."));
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
      this.#hasConnectionUpdate = true;
      this.#connectionState = "open";
      await this.#emit(WHATSAPP_EVENTS.CONNECTION, { state: "open" });
    } else if (connectionUpdate?.connection === "close") {
      const statusCode = readDisconnectCode(connectionUpdate);
      const disconnectError = connectionUpdate?.lastDisconnect?.error;
      if (disconnectError) {
        try {
          this.logger?.warn?.(
            "WhatsApp transport disconnected: " +
            safePairingErrorSummary(disconnectError, this.#pairingRequest?.phoneNumber || "")
          );
        } catch {
          // Diagnostics must never interrupt connection cleanup.
        }
      }
      this.#hasConnectionUpdate = true;
      this.#connectionState = "closed";
      // If the socket closes during the startup delay, let pair() observe
      // the closed state and reject after its wait. Reject immediately only
      // once the pairing-code request is actually in flight.
      if (this.#pairingRequest?.requested) {
        this.#pairingRequest.reject(new Error("WhatsApp transport closed before a pairing code was issued."));
      }
      await this.#emit(WHATSAPP_EVENTS.CONNECTION, {
        state: "closed",
        ...(statusCode === null ? {} : { statusCode })
      });
    } else if (connectionUpdate) {
      this.#connectionState = "connecting";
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
          // A failed open has already performed its own socket cleanup.
        }
      }

      const request = this.#pairingRequest;
      this.#pairingRequest = null;
      if (request?.requested) {
        request.reject(new Error("WhatsApp pairing was cancelled."));
      }

      const socket = this.#socket;
      if (!socket) return;

      this.#socket = null;
      this.#authState = null;
      this.#connectionState = "closed";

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
