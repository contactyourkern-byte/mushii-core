export class EventBus {
  #listeners = new Map();

  on(eventName, handler) {
    if (typeof eventName !== "string" || eventName.trim() === "") {
      throw new TypeError("eventName must be a non-empty string");
    }
    if (typeof handler !== "function") {
      throw new TypeError("handler must be a function");
    }

    const handlers = this.#listeners.get(eventName) ?? new Set();
    handlers.add(handler);
    this.#listeners.set(eventName, handlers);

    return () => {
      handlers.delete(handler);
      if (handlers.size === 0) this.#listeners.delete(eventName);
    };
  }

  async emit(eventName, payload) {
    const handlers = [...(this.#listeners.get(eventName) ?? [])];
    const results = await Promise.allSettled(handlers.map((handler) => Promise.resolve().then(() => handler(payload))));
    const errors = results.filter((result) => result.status === "rejected").map((result) => result.reason);
    if (errors.length > 0) {
      throw new AggregateError(errors, `One or more handlers failed for event: ${eventName}`);
    }
    return handlers.length;
  }

  listenerCount(eventName) {
    return this.#listeners.get(eventName)?.size ?? 0;
  }

  clear() {
    this.#listeners.clear();
  }
}
