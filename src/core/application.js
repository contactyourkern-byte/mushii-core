import { EventBus } from "./event-bus.js";
import { createLogger } from "./logger.js";

export class MushiiApplication {
  constructor(config) {
    this.config = config;
    this.logger = createLogger({ level: config.logLevel, scope: "mushii-core" });
    this.events = new EventBus();
    this.started = false;
  }

  async start() {
    if (this.started) return;

    if (this.config.whatsappEnabled) {
      throw new Error(
        "WhatsApp cannot start yet: the WhatsApp adapter and secure auth storage are not implemented."
      );
    }

    this.started = true;
    this.logger.info("MUSHII CORE initialized", {
      nodeEnv: this.config.nodeEnv,
      timezone: this.config.timezone,
      whatsappEnabled: this.config.whatsappEnabled
    });
  }

  async stop() {
    if (!this.started) return;
    this.events.clear();
    this.started = false;
    this.logger.info("MUSHII CORE stopped");
  }
}
