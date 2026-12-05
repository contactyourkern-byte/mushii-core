import { randomUUID } from "node:crypto";
import {
  MAX_REMINDER_DELAY_MS,
  MIN_REMINDER_DELAY_MS
} from "./reminder-time.js";

export const REMINDER_DUE_EVENT = "lifeos.reminder-due";

const DIRECT_JID_PATTERN = /^\d{5,20}@(s\.whatsapp\.net|lid)$/;
const MAX_TIMEOUT_MS = 2_147_483_647;
const DEFAULT_RETRY_DELAY_MS = 60_000;

function assertDirectJid(value, field) {
  if (typeof value !== "string" || !DIRECT_JID_PATTERN.test(value)) {
    throw new TypeError(field + " must be a direct private-chat JID.");
  }
}

function copyReminder(reminder) {
  return Object.freeze({
    id: reminder.id,
    ownerJid: reminder.ownerJid,
    chatJid: reminder.chatJid,
    text: reminder.text,
    createdAt: reminder.createdAt,
    dueAt: reminder.dueAt
  });
}

export class ReminderService {
  #running = false;
  #timers = new Map();
  #queue = Promise.resolve();

  constructor({
    store,
    eventBus,
    clock = Date.now,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    idFactory = randomUUID,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
    logger = null
  } = {}) {
    if (!store || typeof store.listAll !== "function" ||
        typeof store.listForOwner !== "function" ||
        typeof store.create !== "function" ||
        typeof store.delete !== "function") {
      throw new TypeError("store must implement listAll, listForOwner, create and delete.");
    }
    if (!eventBus || typeof eventBus.emit !== "function" ||
        typeof eventBus.listenerCount !== "function") {
      throw new TypeError("eventBus must implement emit and listenerCount.");
    }
    if (typeof clock !== "function" || typeof setTimer !== "function" ||
        typeof clearTimer !== "function" || typeof idFactory !== "function") {
      throw new TypeError("clock, timer functions and idFactory must be functions.");
    }
    if (!Number.isSafeInteger(retryDelayMs) || retryDelayMs < 1_000 ||
        retryDelayMs > 60 * 60 * 1_000) {
      throw new RangeError("retryDelayMs must be between 1 second and 1 hour.");
    }

    this.store = store;
    this.eventBus = eventBus;
    this.clock = clock;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.idFactory = idFactory;
    this.retryDelayMs = retryDelayMs;
    this.logger = logger;
  }

  #exclusive(operation) {
    const pending = this.#queue.then(operation, operation);
    this.#queue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  async start() {
    return this.#exclusive(async () => {
      if (this.#running) return this;
      this.#running = true;

      try {
        const reminders = await this.store.listAll();
        for (const reminder of reminders) this.#schedule(reminder);
        return this;
      } catch (error) {
        this.#running = false;
        for (const timer of this.#timers.values()) this.clearTimer(timer);
        this.#timers.clear();
        throw error;
      }
    });
  }

  async stop() {
    return this.#exclusive(async () => {
      this.#running = false;
      for (const timer of this.#timers.values()) this.clearTimer(timer);
      this.#timers.clear();
      return this;
    });
  }

  async create({ ownerJid, chatJid, text, delayMs } = {}) {
    assertDirectJid(ownerJid, "ownerJid");
    assertDirectJid(chatJid, "chatJid");
    if (typeof text !== "string" || text.trim() === "" || text.trim().length > 500) {
      throw new TypeError("Reminder text must contain 1 to 500 characters.");
    }
    if (!Number.isSafeInteger(delayMs) ||
        delayMs < MIN_REMINDER_DELAY_MS || delayMs > MAX_REMINDER_DELAY_MS) {
      throw new RangeError("Reminder delay must be between 5 seconds and 7 days.");
    }

    return this.#exclusive(async () => {
      const createdAt = this.clock();
      const dueAt = createdAt + delayMs;
      if (!Number.isSafeInteger(createdAt) || !Number.isSafeInteger(dueAt)) {
        throw new RangeError("Reminder timestamp is outside the supported range.");
      }

      const reminder = {
        id: this.idFactory(),
        ownerJid,
        chatJid,
        text: text.trim(),
        createdAt,
        dueAt
      };

      const saved = await this.store.create(reminder);
      if (this.#running) this.#schedule(saved);
      return copyReminder(saved);
    });
  }

  async listForOwner(ownerJid) {
    assertDirectJid(ownerJid, "ownerJid");
    return this.#exclusive(async () => {
      const reminders = await this.store.listForOwner(ownerJid);
      return reminders.map(copyReminder);
    });
  }

  async cancel(ownerJid, selector) {
    assertDirectJid(ownerJid, "ownerJid");
    if (typeof selector !== "string" || !/^[a-f0-9-]{4,36}$/i.test(selector)) {
      throw new TypeError("Provide at least 4 characters from a reminder id.");
    }

    return this.#exclusive(async () => {
      const matches = (await this.store.listForOwner(ownerJid))
        .filter((reminder) => reminder.id.toLowerCase().startsWith(selector.toLowerCase()));

      if (matches.length === 0) return { status: "not-found" };
      if (matches.length > 1) return { status: "ambiguous" };

      const reminder = matches[0];
      const deleted = await this.store.delete(reminder.id, ownerJid);
      if (!deleted) return { status: "not-found" };

      const timer = this.#timers.get(reminder.id);
      if (timer !== undefined) {
        this.clearTimer(timer);
        this.#timers.delete(reminder.id);
      }

      return { status: "cancelled", id: reminder.id };
    });
  }

  #schedule(reminder, overrideDelayMs) {
    if (!this.#running) return;

    const existing = this.#timers.get(reminder.id);
    if (existing !== undefined) this.clearTimer(existing);

    const remaining = overrideDelayMs ?? Math.max(0, reminder.dueAt - this.clock());
    const delay = Math.min(MAX_TIMEOUT_MS, Math.max(0, remaining));
    const timer = this.setTimer(() => this.#fire(reminder.id), delay);
    this.#timers.set(reminder.id, timer);
    timer?.unref?.();
  }

  async #fire(id) {
    try {
      await this.#exclusive(async () => {
        this.#timers.delete(id);
        if (!this.#running) return;

        const reminder = (await this.store.listAll()).find((item) => item.id === id);
        if (!reminder || !this.#running) return;

        const now = this.clock();
        if (!Number.isSafeInteger(now)) {
          this.#schedule(reminder, this.retryDelayMs);
          return;
        }
        if (reminder.dueAt > now) {
          this.#schedule(reminder);
          return;
        }

        try {
          if (this.eventBus.listenerCount(REMINDER_DUE_EVENT) < 1) {
            throw new Error("No reminder delivery listener is registered.");
          }

          const handlerCount = await this.eventBus.emit(
            REMINDER_DUE_EVENT,
            copyReminder(reminder)
          );
          if (handlerCount < 1) {
            throw new Error("Reminder delivery event was not handled.");
          }

          await this.store.delete(reminder.id, reminder.ownerJid);
        } catch {
          this.logger?.warn?.("Reminder delivery failed; a retry has been scheduled.");
          if (this.#running) this.#schedule(reminder, this.retryDelayMs);
        }
      });
    } catch {
      this.logger?.error?.("Reminder scheduler could not process a pending reminder.");
    }
  }
}
