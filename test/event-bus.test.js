import test from "node:test";
import assert from "node:assert/strict";
import { EventBus } from "../src/core/event-bus.js";

test("emits payloads to registered handlers", async () => {
  const bus = new EventBus();
  const received = [];
  bus.on("message.private", (payload) => received.push(payload.text));
  const count = await bus.emit("message.private", { text: "hello" });
  assert.equal(count, 1);
  assert.deepEqual(received, ["hello"]);
});

test("unsubscribe removes a handler", async () => {
  const bus = new EventBus();
  const handler = () => {};
  const unsubscribe = bus.on("status.received", handler);
  assert.equal(bus.listenerCount("status.received"), 1);
  unsubscribe();
  assert.equal(bus.listenerCount("status.received"), 0);
});

test("reports handler errors without skipping other handlers", async () => {
  const bus = new EventBus();
  let secondHandlerRan = false;
  bus.on("test.event", () => { throw new Error("failure"); });
  bus.on("test.event", () => { secondHandlerRan = true; });
  await assert.rejects(bus.emit("test.event"), AggregateError);
  assert.equal(secondHandlerRan, true);
});
