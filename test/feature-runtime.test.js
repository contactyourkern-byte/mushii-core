import test from "node:test";
import assert from "node:assert/strict";
import { FeatureRuntime } from "../src/core/feature-runtime.js";

function feature(name, calls, hooks = {}) {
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

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("validates the feature list and unique lifecycle contracts", () => {
  assert.throws(() => new FeatureRuntime(null), /array/);
  assert.throws(() => new FeatureRuntime([null]), /Each feature/);
  assert.throws(() => new FeatureRuntime([{ name: " " }]), /non-empty name/);
  assert.throws(() => new FeatureRuntime([
    { name: "notes", start() {}, stop() {} },
    { name: "notes", start() {}, stop() {} }
  ]), /unique/);
  assert.throws(() => new FeatureRuntime([
    { name: "notes", start() {} }
  ]), /start\(\) and stop\(\)/);
});

test("starts features in declaration order and stops them in reverse order", async () => {
  const calls = [];
  const runtime = new FeatureRuntime([
    feature("reminder-delivery", calls),
    feature("reminder-service", calls),
    feature("private-commands", calls)
  ]);

  assert.equal(runtime.started, false);
  assert.deepEqual(runtime.activeFeatures, []);

  await runtime.start();

  assert.equal(runtime.started, true);
  assert.deepEqual(runtime.activeFeatures, [
    "reminder-delivery",
    "reminder-service",
    "private-commands"
  ]);
  assert.deepEqual(calls, [
    "start:reminder-delivery",
    "start:reminder-service",
    "start:private-commands"
  ]);

  await runtime.stop();

  assert.equal(runtime.started, false);
  assert.deepEqual(runtime.activeFeatures, []);
  assert.deepEqual(calls, [
    "start:reminder-delivery",
    "start:reminder-service",
    "start:private-commands",
    "stop:private-commands",
    "stop:reminder-service",
    "stop:reminder-delivery"
  ]);
});

test("start and stop are idempotent when called repeatedly", async () => {
  const calls = [];
  const runtime = new FeatureRuntime([feature("notes", calls)]);

  await runtime.start();
  await runtime.start();
  await runtime.stop();
  await runtime.stop();

  assert.deepEqual(calls, ["start:notes", "stop:notes"]);
});

test("concurrent starts share one effective activation", async () => {
  const calls = [];
  const gate = deferred();
  const entered = deferred();
  const runtime = new FeatureRuntime([
    feature("private-commands", calls, {
      start: () => {
        entered.resolve();
        return gate.promise;
      }
    })
  ]);

  const first = runtime.start();
  const second = runtime.start();

  await entered.promise;
  assert.deepEqual(calls, ["start:private-commands"]);

  gate.resolve();
  await Promise.all([first, second]);

  assert.equal(runtime.started, true);
  assert.deepEqual(calls, ["start:private-commands"]);
});

test("serializes stop after an in-progress start", async () => {
  const calls = [];
  const gate = deferred();
  const entered = deferred();
  const runtime = new FeatureRuntime([
    feature("reminders", calls, {
      start: () => {
        entered.resolve();
        return gate.promise;
      }
    })
  ]);

  const starting = runtime.start();
  const stopping = runtime.stop();

  await entered.promise;
  assert.deepEqual(calls, ["start:reminders"]);

  gate.resolve();
  await Promise.all([starting, stopping]);

  assert.equal(runtime.started, false);
  assert.deepEqual(calls, ["start:reminders", "stop:reminders"]);
});

test("rolls back the partially-started feature and all prior features in reverse order", async () => {
  const calls = [];
  const failure = new Error("private command startup failed");
  const runtime = new FeatureRuntime([
    feature("reminder-delivery", calls),
    feature("reminder-service", calls),
    feature("private-commands", calls, {
      start: () => { throw failure; }
    }),
    feature("status", calls)
  ]);

  await assert.rejects(runtime.start(), (error) => {
    assert.equal(error, failure);
    return true;
  });

  assert.equal(runtime.started, false);
  assert.deepEqual(runtime.activeFeatures, []);
  assert.deepEqual(calls, [
    "start:reminder-delivery",
    "start:reminder-service",
    "start:private-commands",
    "stop:private-commands",
    "stop:reminder-service",
    "stop:reminder-delivery"
  ]);
});

test("attempts every rollback even if one cleanup fails", async () => {
  const calls = [];
  const startFailure = new Error("start failed");
  const cleanupFailure = new Error("stop failed");
  const runtime = new FeatureRuntime([
    feature("storage", calls),
    feature("delivery", calls, {
      start: () => { throw startFailure; },
      stop: () => { throw cleanupFailure; }
    })
  ]);

  await assert.rejects(runtime.start(), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.errors[0], startFailure);
    assert.equal(error.errors[1], cleanupFailure);
    return true;
  });

  assert.equal(runtime.started, false);
  assert.equal(runtime.faulted, true);
  assert.deepEqual(runtime.activeFeatures, []);
  await assert.rejects(runtime.start(), /runtime is faulted/);
  assert.deepEqual(calls, [
    "start:storage",
    "start:delivery",
    "stop:delivery",
    "stop:storage"
  ]);
});

test("stop attempts every feature and reports all cleanup failures", async () => {
  const calls = [];
  const firstFailure = new Error("commands stop failed");
  const secondFailure = new Error("service stop failed");
  const runtime = new FeatureRuntime([
    feature("delivery", calls),
    feature("service", calls, { stop: () => { throw secondFailure; } }),
    feature("commands", calls, { stop: () => { throw firstFailure; } })
  ]);

  await runtime.start();

  await assert.rejects(runtime.stop(), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [firstFailure, secondFailure]);
    return true;
  });

  assert.equal(runtime.started, false);
  assert.equal(runtime.faulted, true);
  assert.deepEqual(runtime.activeFeatures, []);
  await assert.rejects(runtime.start(), /runtime is faulted/);
  assert.deepEqual(calls, [
    "start:delivery",
    "start:service",
    "start:commands",
    "stop:commands",
    "stop:service",
    "stop:delivery"
  ]);
});

test("can be started again after a clean stop", async () => {
  const calls = [];
  const runtime = new FeatureRuntime([feature("notes", calls)]);

  await runtime.start();
  await runtime.stop();
  await runtime.start();

  assert.equal(runtime.started, true);
  assert.deepEqual(calls, [
    "start:notes",
    "stop:notes",
    "start:notes"
  ]);
});

test("an empty feature runtime is a safe no-op", async () => {
  const runtime = new FeatureRuntime();

  await runtime.start();
  assert.deepEqual(runtime.activeFeatures, []);
  assert.equal(runtime.started, false);

  await runtime.stop();
  assert.deepEqual(runtime.activeFeatures, []);
});
