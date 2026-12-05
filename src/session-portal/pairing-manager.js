import { randomUUID } from "node:crypto";

const ACTIVE_ATTEMPT_STATES = new Set(["requesting_code", "awaiting_link"]);

function portalError(code, message, status = 409) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

function validPhoneNumber(value) {
  return typeof value === "string" && /^[1-9]\d{7,14}$/.test(value);
}

function publicAttempt(attempt) {
  if (!attempt) return null;
  const result = {
    id: attempt.id,
    status: attempt.status,
    createdAt: attempt.createdAt,
    expiresAt: attempt.expiresAt
  };
  if (
    attempt.status === "awaiting_link" &&
    attempt.pairingCode &&
    Date.now() < attempt.expiresAt
  ) {
    result.pairingCode = attempt.pairingCode;
  }
  return result;
}

export class WhatsAppPairingManager {
  #authStore;
  #createTransport;
  #createInitialCredentials;
  #pairingCodeTimeoutMs;
  #connectionTimeoutMs;
  #transport = null;
  #attempt = null;
  #sessionState = "unpaired";
  #sessionPaired = false;
  #creatingAttempt = false;
  #started = false;

  constructor({
    authStore,
    createTransport,
    createInitialCredentials,
    pairingCodeTimeoutMs = 90_000,
    connectionTimeoutMs = 180_000
  } = {}) {
    if (!authStore || typeof authStore.load !== "function") {
      throw new TypeError("authStore must implement load().");
    }
    if (typeof createTransport !== "function") {
      throw new TypeError("createTransport must be a function.");
    }
    if (typeof createInitialCredentials !== "function") {
      throw new TypeError("createInitialCredentials must be a function.");
    }
    if (!Number.isInteger(pairingCodeTimeoutMs) || pairingCodeTimeoutMs < 10_000 || pairingCodeTimeoutMs > 180_000) {
      throw new RangeError("pairingCodeTimeoutMs must be between 10000 and 180000.");
    }
    if (!Number.isInteger(connectionTimeoutMs) || connectionTimeoutMs < 10_000 || connectionTimeoutMs > 600_000) {
      throw new RangeError("connectionTimeoutMs must be between 10000 and 600000.");
    }

    this.#authStore = authStore;
    this.#createTransport = createTransport;
    this.#createInitialCredentials = createInitialCredentials;
    this.#pairingCodeTimeoutMs = pairingCodeTimeoutMs;
    this.#connectionTimeoutMs = connectionTimeoutMs;
  }

  async start() {
    if (this.#started) return this.getSessionStatus();
    this.#started = true;

    const authState = await this.#authStore.load();
    if (authState?.creds?.registered !== true) {
      this.#sessionPaired = false;
      this.#sessionState = "unpaired";
      return this.getSessionStatus();
    }

    const transport = this.#createTransport();
    this.#transport = transport;
    this.#sessionPaired = true;
    this.#sessionState = "connecting";

    try {
      await transport.adapter.start();
      this.#watchConnection(transport, null);
    } catch (error) {
      this.#transport = null;
      this.#sessionPaired = true;
      this.#sessionState = "disconnected";
      transport.unsubscribe?.();
      await transport.adapter.stop().catch(() => {});
      throw error;
    }

    return this.getSessionStatus();
  }

  async createAttempt(phoneNumber) {
    if (!validPhoneNumber(phoneNumber)) {
      throw portalError("INVALID_PHONE_NUMBER", "Use an international phone number with 8 to 15 digits.", 400);
    }
    if (!this.#started) {
      throw portalError("PAIRING_SERVICE_NOT_STARTED", "The private pairing service is not ready.", 503);
    }
    if (this.#creatingAttempt) {
      throw portalError("PAIRING_IN_PROGRESS", "A pairing attempt is already being prepared.", 409);
    }

    this.#creatingAttempt = true;
    try {
      if (this.#sessionPaired) {
        throw portalError("SESSION_ALREADY_REGISTERED", "A WhatsApp session already exists. Reconnect it instead of pairing again.", 409);
      }
      if (this.#attempt && ACTIVE_ATTEMPT_STATES.has(this.#attempt.status)) {
        throw portalError("PAIRING_IN_PROGRESS", "A pairing attempt is already active.", 409);
      }

      const stored = await this.#authStore.load();
      if (stored?.creds?.registered === true) {
        this.#sessionPaired = true;
        throw portalError("SESSION_ALREADY_REGISTERED", "A WhatsApp session already exists. Reconnect it instead of pairing again.", 409);
      }
      if (this.#transport) {
        await this.#disposeTransport(this.#transport);
        this.#transport = null;
      }

      const attempt = {
        id: randomUUID(),
        status: "requesting_code",
        createdAt: new Date().toISOString(),
        expiresAt: Date.now() + this.#connectionTimeoutMs,
        pairingCode: null
      };
      const transport = this.#createTransport();
      this.#attempt = attempt;
      this.#transport = transport;
      this.#sessionPaired = false;
      this.#sessionState = "pairing";

      try {
        const pairingCode = await transport.adapter.pair(phoneNumber, {
          createInitialCredentials: this.#createInitialCredentials,
          timeoutMs: this.#pairingCodeTimeoutMs
        });

        // A browser may cancel while the Baileys pairing request is still
        // waiting for a code. Never resurrect a cancelled transport.
        if (this.#transport !== transport || attempt.status !== "requesting_code") {
          await this.#disposeTransport(transport);
          return publicAttempt(attempt);
        }

        attempt.status = "awaiting_link";
        attempt.pairingCode = pairingCode;
        this.#watchConnection(transport, attempt);
        return publicAttempt(attempt);
      } catch {
        if (ACTIVE_ATTEMPT_STATES.has(attempt.status)) {
          attempt.status = "failed";
          attempt.pairingCode = null;
        }
        const storedAfterFailure = await this.#authStore.load().catch(() => null);
        this.#sessionPaired = storedAfterFailure?.creds?.registered === true;
        this.#sessionState = this.#sessionPaired ? "disconnected" : "unpaired";
        await this.#disposeTransport(transport);
        if (this.#transport === transport) this.#transport = null;
        if (attempt.status === "cancelled") {
          return publicAttempt(attempt);
        }
        throw portalError("PAIRING_FAILED", "WhatsApp could not issue a pairing code. Check the number and backend connectivity, then try again.", 502);
      }
    } finally {
      this.#creatingAttempt = false;
    }
  }

  getAttempt(attemptId) {
    if (!this.#attempt || this.#attempt.id !== attemptId) return null;
    if (
      this.#attempt.status === "awaiting_link" &&
      Date.now() >= this.#attempt.expiresAt
    ) {
      this.#attempt.status = "expired";
      this.#attempt.pairingCode = null;
      this.#sessionPaired = false;
      this.#sessionState = "unpaired";
      const transport = this.#transport;
      this.#transport = null;
      if (transport) void this.#disposeTransport(transport);
    }
    return publicAttempt(this.#attempt);
  }

  async cancelAttempt(attemptId) {
    if (!this.#attempt || this.#attempt.id !== attemptId) return null;
    if (!ACTIVE_ATTEMPT_STATES.has(this.#attempt.status)) {
      return publicAttempt(this.#attempt);
    }

    this.#attempt.status = "cancelled";
    this.#attempt.pairingCode = null;
    this.#sessionPaired = false;
    this.#sessionState = "unpaired";
    const transport = this.#transport;
    this.#transport = null;
    if (transport) await this.#disposeTransport(transport);
    return publicAttempt(this.#attempt);
  }

  getActiveAttempt() {
    if (!this.#attempt || !ACTIVE_ATTEMPT_STATES.has(this.#attempt.status)) return null;
    return publicAttempt(this.#attempt);
  }

  getSessionStatus() {
    if (this.#transport?.adapter?.connectionState === "open") {
      this.#sessionState = "connected";
    } else if (
      this.#transport?.adapter?.connectionState === "closed" &&
      this.#sessionState === "connected"
    ) {
      this.#sessionState = "disconnected";
    }

    return {
      state: this.#sessionState,
      paired: this.#sessionPaired
    };
  }

  async stop() {
    const transport = this.#transport;
    this.#transport = null;
    if (transport) await this.#disposeTransport(transport);
    this.#started = false;
    if (this.#sessionState !== "connected") this.#sessionState = "unpaired";
  }

  #watchConnection(transport, attempt) {
    const eventBus = transport.eventBus;
    if (eventBus && typeof eventBus.on === "function") {
      transport.unsubscribe = eventBus.on("whatsapp.connection", (event) => {
        if (this.#transport !== transport) return;
        if (event?.state === "open") {
          this.#sessionPaired = true;
          this.#sessionState = "connected";
          if (attempt) {
            attempt.status = "connected";
            attempt.pairingCode = null;
          }
        } else if (event?.state === "closed") {
          this.#sessionState = "disconnected";
          if (attempt && ACTIVE_ATTEMPT_STATES.has(attempt.status)) {
            this.#sessionPaired = false;
            attempt.status = "failed";
            attempt.pairingCode = null;
          }
        }
      });
    }

    void transport.adapter.waitForConnection({ timeoutMs: this.#connectionTimeoutMs })
      .then(() => {
        if (this.#transport !== transport) return;
        this.#sessionPaired = true;
        this.#sessionState = "connected";
        if (attempt) {
          attempt.status = "connected";
          attempt.pairingCode = null;
        }
      })
      .catch(async () => {
        if (this.#transport !== transport) return;
        if (attempt && ACTIVE_ATTEMPT_STATES.has(attempt.status)) {
          attempt.status = "failed";
          attempt.pairingCode = null;
        }
        const storedAfterClose = await this.#authStore.load().catch(() => null);
        this.#sessionPaired = attempt?.status === "connected" || storedAfterClose?.creds?.registered === true;
        this.#sessionState = this.#sessionPaired ? "disconnected" : "unpaired";
        this.#transport = null;
        await this.#disposeTransport(transport);
      });
  }

  async #disposeTransport(transport) {
    transport.unsubscribe?.();
    await transport.adapter.stop().catch(() => {});
  }
}
