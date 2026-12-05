import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { MushiiApplication } from "../src/core/application.js";

function deferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeFeature(name, calls, hooks = {}) {
  return {
    name,
    async start() {
      calls.push("start:" + name);
      await hooks.start?.();
    },
    async stop() {
      calls.push("stop:" + name);
      await hooks.stop?.();
    }
  };
}

test("application starts and stops cleanly", async () => {
  const original = console.log;
  console.log = () => {};
  const app = new MushiiApplication(loadConfig({}));
  try {
    assert.equal(app.started, false);
    await app.start();
    assert.equal(app.started, true);
    await app.start();
    assert.equal(app.started, true);
    await app.stop();
    assert.equal(app.started, false);
  } finally {
    await app.stop();
    console.log = original;
  }
});

test("refuses to start WhatsApp before its secure pairing lifecycle is ready", async () => {
  const calls = [];
  const app = new MushiiApplication(
    loadConfig({
      WHATSAPP_ENABLED: "true",
      MUSHII_AUTH_ENCRYPTION_KEY: Buffer.alloc(32, 0x51).toString("base64")
    }),
    {
      featureFactory: () => [
        makeFeature("private-commands", calls)
      ]
    }
  );

  await assert.rejects(
    app.start(),
    /secure pairing lifecycle is not implemented and enabled/
  );
  assert.equal(app.started, false);
  assert.deepEqual(calls, []);
});

test("feature factory receives the application event bus and config", async () => {
  const calls = [];
  let receivedContext;
  const config = loadConfig({});

  const app = new MushiiApplication(config, {
    featureFactory(context) {
      receivedContext = context;
      return [makeFeature("notes", calls)];
    }
  });

  assert.equal(receivedContext.config, config);
  assert.equal(receivedContext.events, app.events);
  assert.equal(receivedContext.logger, app.logger);

  await app.start();
  assert.deepEqual(calls, ["start:notes"]);
  await app.stop();
});

test("application starts feature services in order and shuts them down in reverse order", async () => {
  const original = console.log;
  console.log = () => {};
  const calls = [];

  const app = new MushiiApplication(loadConfig({}), {
    featureFactory: () => [
      makeFeature("reminder-delivery", calls),
      makeFeature("reminder-service", calls),
      makeFeature("private-commands", calls)
    ]
  });

  try {
    await app.start();
    assert.equal(app.started, true);
    assert.deepEqual(app.features.activeFeatures, [
      "reminder-delivery",
      "reminder-service",
      "private-commands"
    ]);

    await app.stop();

    assert.equal(app.started, false);
    assert.deepEqual(calls, [
      "start:reminder-delivery",
      "start:reminder-service",
      "start:private-commands",
      "stop:private-commands",
      "stop:reminder-service",
      "stop:reminder-delivery"
    ]);
  } finally {
    await app.stop().catch(() => {});
    console.log = original;
  }
});

test("application rolls back features and clears event listeners when startup fails", async () => {
  const calls = [];
  const failure = new Error("feature startup failed");

  const app = new MushiiApplication(loadConfig({}), {
    featureFactory: () => [
      makeFeature("reminder-delivery", calls),
      makeFeature("reminder-service", calls, {
        start: () => { throw failure; }
      }),
      makeFeature("private-commands", calls)
    ]
  });

  app.events.on("test", () => {});

  await assert.rejects(app.start(), (error) => error === failure);

  assert.equal(app.started, false);
  assert.equal(app.events.listenerCount("test"), 0);
  assert.deepEqual(calls, [
    "start:reminder-delivery",
    "start:reminder-service",
    "stop:reminder-service",
    "stop:reminder-delivery"
  ]);
});

test("concurrent application starts are serialized and only start features once", async () => {
  const original = console.log;
  console.log = () => {};
  const calls = [];
  const gate = deferred();
  const entered = deferred();

  const app = new MushiiApplication(loadConfig({}), {
    featureFactory: () => [
      makeFeature("commands", calls, {
        start: () => {
          entered.resolve();
          return gate.promise;
        }
      })
    ]
  });

  try {
    const first = app.start();
    const second = app.start();

    await entered.promise;
    assert.deepEqual(calls, ["start:commands"]);

    gate.resolve();
    await Promise.all([first, second]);

    assert.equal(app.started, true);
    assert.deepEqual(calls, ["start:commands"]);
  } finally {
    await app.stop();
    console.log = original;
  }
});

test("stop waits for application startup and then stops the active features", async () => {
  const original = console.log;
  console.log = () => {};
  const calls = [];
  const gate = deferred();
  const entered = deferred();

  const app = new MushiiApplication(loadConfig({}), {
    featureFactory: () => [
      makeFeature("reminders", calls, {
        start: () => {
          entered.resolve();
          return gate.promise;
        }
      })
    ]
  });

  try {
    const starting = app.start();
    const stopping = app.stop();

    await entered.promise;
    assert.deepEqual(calls, ["start:reminders"]);

    gate.resolve();
    await Promise.all([starting, stopping]);

    assert.equal(app.started, false);
    assert.deepEqual(calls, ["start:reminders", "stop:reminders"]);
  } finally {
    await app.stop().catch(() => {});
    console.log = original;
  }
});

test("application stop clears the event bus even when a feature stop fails", async () => {
  const original = console.log;
  console.log = () => {};
  const calls = [];

  const app = new MushiiApplication(loadConfig({}), {
    featureFactory: () => [
      makeFeature("delivery", calls),
      makeFeature("commands", calls, {
        stop: () => { throw new Error("command shutdown failed"); }
      })
    ]
  });

  app.events.on("test", () => {});
  try {
    await app.start();
    await assert.rejects(app.stop(), AggregateError);
    assert.equal(app.started, false);
    assert.equal(app.events.listenerCount("test"), 0);
    assert.deepEqual(calls, [
      "start:delivery",
      "start:commands",
      "stop:commands",
      "stop:delivery"
    ]);
  } finally {
    await app.stop().catch(() => {});
    console.log = original;
  }
});

test("feature factory must be synchronous", () => {
  assert.throws(
    () => new MushiiApplication(loadConfig({}), {
      featureFactory: async () => []
    }),
    /return its feature list synchronously/
  );
});
