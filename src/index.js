import { loadConfig } from "./config.js";
import { MushiiApplication } from "./core/application.js";

const config = loadConfig();
const app = new MushiiApplication(config);
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.logger.info("Shutdown requested", { signal });
  await app.stop();
}

process.once("SIGINT", () => {
  void shutdown("SIGINT").finally(() => { process.exitCode = 0; });
});
process.once("SIGTERM", () => {
  void shutdown("SIGTERM").finally(() => { process.exitCode = 0; });
});

try {
  await app.start();
} catch (error) {
  console.error("MUSHII failed to start:", error);
  process.exitCode = 1;
}
