# MUSHII feature lifecycle

## Purpose

`FeatureRuntime` is the application-owned coordinator for startable MUSHII features. It keeps module initialization order explicit and performs shutdown in reverse order. This is important when one feature depends on another feature's event listener or transport service.

A feature supplied to the runtime has this contract:

```js
{
  name: "reminder-delivery",
  async start() {},
  async stop() {}
}
```

Features are started sequentially in the order returned by the application feature factory. Every feature whose `start()` is invoked is included in rollback, because it may have partially acquired resources before rejecting. Shutdown always attempts every active feature, in reverse order, even if an earlier stop fails.

## Application composition

`MushiiApplication` accepts a synchronous `featureFactory`. The factory is called once during construction with the application context:

```js
const app = new MushiiApplication(config, {
  featureFactory: ({ config, events, logger }) => {
    const notes = createNotesFeature({ config });
    const reminders = createReminderFeature({ config });
    const reminderDelivery = createReminderDelivery({ events, logger });
    const privateCommands = createPrivateCommandFeature({ events, notes, reminders });

    return [
      reminderDelivery,
      reminders,
      privateCommands
    ];
  }
});
```

The example describes the intended composition boundary; the concrete Notes, reminder and private-command factories are still reviewed as separate pull requests and are not wired into the default application yet. Factories should only construct objects. They must not start sockets, timers, write files or subscribe to events before the application calls `start()`.

The ordering is deliberate: reminder delivery subscribes before the reminder scheduler starts, so an overdue reminder emitted during scheduler startup already has a consumer. Private commands start after the dependencies they use. Shutdown reverses that order so command handling stops before its dependencies.

## Lifecycle guarantees

- Calls to application `start()` and `stop()` are serialized.
- Repeated starts while running and repeated stops while stopped are safe.
- A failed startup stops the failing feature and all features that started earlier, in reverse order.
- A failed cleanup does not prevent later cleanup operations from being attempted.
- Shutdown failures and rollback failures are reported using `AggregateError`.
- The event bus is cleared when application shutdown completes or startup fails.
- If cleanup fails, the feature runtime becomes faulted and refuses another start in the same process. This avoids silently duplicating resources whose previous stop state is unknown.
- A clean stop permits the runtime to be started again.

## Operational boundaries

The coordinator does not decide feature permissions, WhatsApp pairing, owner identity or whether a feature should be enabled. Those checks belong to config and the relevant feature/security boundary.

The default `src/index.js` still creates MUSHII without feature factories. No reminder scheduler, command responder, WhatsApp adapter, QR flow or live connection is activated by this change. The real feature composition will be added after its separate feature modules have been reviewed and integrated.
