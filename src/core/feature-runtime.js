export class FeatureRuntime {
  #features;
  #active = [];
  #queue = Promise.resolve();
  #faulted = false;

  constructor(features = []) {
    if (!Array.isArray(features)) {
      throw new TypeError("features must be an array.");
    }

    const names = new Set();
    this.#features = features.map((feature) => {
      if (!feature || typeof feature !== "object") {
        throw new TypeError("Each feature must be an object with start and stop methods.");
      }
      if (typeof feature.name !== "string" || feature.name.trim() === "") {
        throw new TypeError("Each feature must have a non-empty name.");
      }
      if (names.has(feature.name)) {
        throw new TypeError("Feature names must be unique.");
      }
      if (typeof feature.start !== "function" || typeof feature.stop !== "function") {
        throw new TypeError('Feature "' + feature.name + '" must implement start() and stop().');
      }

      names.add(feature.name);
      return Object.freeze({
        name: feature.name,
        instance: feature
      });
    });
  }

  get started() {
    return this.#active.length === this.#features.length && this.#features.length > 0;
  }

  get activeFeatures() {
    return Object.freeze(this.#active.map((feature) => feature.name));
  }

  get faulted() {
    return this.#faulted;
  }

  start() {
    return this.#enqueue(() => this.#start());
  }

  stop() {
    return this.#enqueue(() => this.#stop());
  }

  async #start() {
    if (this.#faulted) {
      throw new Error("Feature runtime is faulted after an incomplete cleanup; restart the process before starting it again.");
    }
    if (this.started || this.#active.length > 0) return;

    try {
      for (const feature of this.#features) {
        // Include the current feature in rollback: start() may have partially
        // acquired resources before it rejects.
        this.#active.push(feature);
        await feature.instance.start();
      }
    } catch (startError) {
      const cleanupErrors = await this.#stopActive();
      if (cleanupErrors.length > 0) {
        this.#faulted = true;
        throw new AggregateError(
          [startError, ...cleanupErrors],
          "Feature startup failed and one or more rollback operations also failed."
        );
      }
      throw startError;
    }
  }

  async #stop() {
    const cleanupErrors = await this.#stopActive();
    if (cleanupErrors.length > 0) {
      this.#faulted = true;
      throw new AggregateError(
        cleanupErrors,
        "One or more features failed to stop cleanly; the runtime cannot safely restart."
      );
    }
  }

  async #stopActive() {
    const cleanupErrors = [];

    while (this.#active.length > 0) {
      const feature = this.#active.pop();
      try {
        await feature.instance.stop();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }

    return cleanupErrors;
  }

  #enqueue(operation) {
    const pending = this.#queue.then(operation, operation);
    this.#queue = pending.then(
      () => undefined,
      () => undefined
    );
    return pending;
  }
}
