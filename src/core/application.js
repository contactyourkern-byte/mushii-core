import { EventBus } from "./event-bus.js";
import { FeatureRuntime } from "./feature-runtime.js";
import { createLogger } from "./logger.js";

export class MushiiApplication {
  #lifecycleQueue = Promise.resolve();

  constructor(config, { featureFactory = () => [] } = {}) {
    if (typeof featureFactory !== "function") {
      throw new TypeError("featureFactory must be a synchronous function.");
    }

    this.config = config;
    this.logger = createLogger({ level: config.logLevel, scope: "mushii-core" });
    this.events = new EventBus();

    const features = featureFactory({
      config: this.config,
      events: this.events,
      logger: this.logger
    });

    if (features && typeof features.then === "function") {
      throw new TypeError("featureFactory must return its feature list synchronously.");
    }

    this.features = new FeatureRuntime(features);
    this.started = false;
  }

  start() {
    return this.#enqueueLifecycle(() => this.#start());
  }

  stop() {
    return this.#enqueueLifecycle(() => this.#stop());
  }

  async #start() {
    if (this.started) return;

    if (this.config.whatsappEnabled) {
      throw new Error(
        "WhatsApp cannot start yet: WhatsApp adapter and secure auth storage are not implemented. The secure pairing lifecycle is not implemented and enabled."
      );
    }

    try {
      await this.features.start();
      this.started = true;
      this.logger.info("MUSHII CORE initialized", {
        nodeEnv: this.config.nodeEnv,
        timezone: this.config.timezone,
        whatsappEnabled: this.config.whatsappEnabled,
        activeFeatures: this.features.activeFeatures
      });
    } catch (error) {
      this.events.clear();
      this.started = false;
      throw error;
    }
  }

  async #stop() {
    if (!this.started && this.features.activeFeatures.length === 0) return;

    try {
      await this.features.stop();
    } finally {
      this.events.clear();
      this.started = false;
      this.logger.info("MUSHII CORE stopped");
    }
  }

  #enqueueLifecycle(operation) {
    const pending = this.#lifecycleQueue.then(operation, operation);
    this.#lifecycleQueue = pending.then(
      () => undefined,
      () => undefined
    );
    return pending;
  }
}
