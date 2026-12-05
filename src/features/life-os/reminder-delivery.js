import { isPrivateWhatsAppJid } from "../../adapters/whatsapp/jids.js";

export const REMINDER_DUE_EVENT = "lifeos.reminder-due";

function normalizeReminder(reminder) {
  if (!reminder || typeof reminder !== "object" || Array.isArray(reminder)) {
    throw new TypeError("Reminder delivery requires a reminder record.");
  }
  if (typeof reminder.id !== "string" || !/^[a-f0-9-]{36}$/i.test(reminder.id)) {
    throw new TypeError("Reminder id is invalid.");
  }
  if (!isPrivateWhatsAppJid(reminder.ownerJid) || !isPrivateWhatsAppJid(reminder.chatJid)) {
    throw new TypeError("Reminder delivery requires a direct private-chat destination.");
  }
  if (typeof reminder.text !== "string" || reminder.text.trim() === "" || reminder.text.length > 500) {
    throw new TypeError("Reminder text must contain 1 to 500 characters.");
  }
  if (!Number.isSafeInteger(reminder.createdAt) || !Number.isSafeInteger(reminder.dueAt) ||
      reminder.dueAt <= reminder.createdAt) {
    throw new TypeError("Reminder timestamps are invalid.");
  }

  return Object.freeze({
    id: reminder.id,
    ownerJid: reminder.ownerJid,
    chatJid: reminder.chatJid,
    text: reminder.text.trim(),
    createdAt: reminder.createdAt,
    dueAt: reminder.dueAt
  });
}

function formatReminderMessage(reminder) {
  return "⏰ 🌱 MUSHII\n\n" + reminder.text + "\n\nIgihe kirageze.";
}

function limitText(text, maximum) {
  const characters = Array.from(text.trim());
  if (characters.length <= maximum) return characters.join("");
  return characters.slice(0, maximum - 1).join("") + "…";
}

export class ReminderDelivery {
  #unsubscribe = null;
  #inFlight = new Set();
  #completed = new Map();

  constructor({
    eventBus,
    sendText,
    eventName = REMINDER_DUE_EVENT,
    maxMessageLength = 4096,
    dedupeLimit = 2000,
    logger = null
  } = {}) {
    if (!eventBus || typeof eventBus.on !== "function") {
      throw new TypeError("eventBus must implement on.");
    }
    if (typeof sendText !== "function") {
      throw new TypeError("sendText must be a function.");
    }
    if (typeof eventName !== "string" || eventName.trim() === "") {
      throw new TypeError("eventName must be a non-empty string.");
    }
    if (!Number.isInteger(maxMessageLength) || maxMessageLength < 2 || maxMessageLength > 16384) {
      throw new RangeError("maxMessageLength must be an integer from 2 to 16384.");
    }
    if (!Number.isInteger(dedupeLimit) || dedupeLimit < 1 || dedupeLimit > 100000) {
      throw new RangeError("dedupeLimit must be an integer from 1 to 100000.");
    }

    this.eventBus = eventBus;
    this.sendText = sendText;
    this.eventName = eventName;
    this.maxMessageLength = maxMessageLength;
    this.dedupeLimit = dedupeLimit;
    this.logger = logger;
  }

  start() {
    if (this.#unsubscribe) return this;
    this.#unsubscribe = this.eventBus.on(this.eventName, (reminder) => this.handle(reminder));
    return this;
  }

  async handle(input) {
    const reminder = normalizeReminder(input);
    const key = reminder.chatJid + "\u0000" + reminder.id;

    if (this.#completed.has(key)) return { status: "duplicate", reminderId: reminder.id };
    if (this.#inFlight.has(key)) return { status: "in-flight", reminderId: reminder.id };

    this.#inFlight.add(key);
    try {
      const message = limitText(formatReminderMessage(reminder), this.maxMessageLength);
      try {
        await this.sendText(reminder.chatJid, message);
      } catch {
        this.logger?.warn?.("Reminder delivery failed; the scheduler can retry it.");
        throw new Error("Reminder delivery failed.");
      }

      this.#rememberCompleted(key);
      return { status: "delivered", reminderId: reminder.id };
    } finally {
      this.#inFlight.delete(key);
    }
  }

  #rememberCompleted(key) {
    this.#completed.delete(key);
    this.#completed.set(key, true);
    while (this.#completed.size > this.dedupeLimit) {
      const oldest = this.#completed.keys().next().value;
      this.#completed.delete(oldest);
    }
  }

  stop() {
    if (!this.#unsubscribe) return;
    const unsubscribe = this.#unsubscribe;
    this.#unsubscribe = null;
    unsubscribe();
  }
}
