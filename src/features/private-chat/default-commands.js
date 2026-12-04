import { evaluateMathExpression } from "./safe-calculator.js";
import {
  createHelpCommand,
  createMenuCommand
} from "./command-registry.js";

const EIGHT_BALL_RESPONSES = Object.freeze([
  "It is certain.",
  "Without a doubt.",
  "Yes, definitely.",
  "Most likely.",
  "Signs point to yes.",
  "Ask again later.",
  "Cannot predict now.",
  "Concentrate and ask again.",
  "Don't count on it.",
  "My reply is no.",
  "Very doubtful."
]);

const JOKES = Object.freeze([
  "Why did the computer get cold? It left its Windows open.",
  "Why do programmers prefer dark mode? Because light attracts bugs.",
  "I told my phone I needed a break. Now it keeps sending me KitKat ads.",
  "Why was the JavaScript developer sad? They didn't know how to null their feelings.",
  "Why did the developer go broke? Because they used up all their cache."
]);

function pick(items, random) {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("Random source must return a value from 0 (inclusive) to 1 (exclusive)");
  }
  return items[Math.floor(value * items.length)];
}

export function formatUptime(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
    throw new TypeError("Uptime must be a non-negative number");
  }
  let remaining = Math.floor(totalSeconds);
  const days = Math.floor(remaining / 86400);
  remaining %= 86400;
  const hours = Math.floor(remaining / 3600);
  remaining %= 3600;
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;

  const parts = [];
  if (days) parts.push(days + "d");
  if (hours || parts.length) parts.push(hours + "h");
  if (minutes || parts.length) parts.push(minutes + "m");
  parts.push(seconds + "s");
  return parts.join(" ");
}

export function createReferenceCommands(registry, {
  prefix = ".",
  random = Math.random,
  uptimeSeconds = () => process.uptime()
} = {}) {
  if (!registry || typeof registry.register !== "function") {
    throw new TypeError("A command registry is required");
  }
  if (typeof random !== "function" || typeof uptimeSeconds !== "function") {
    throw new TypeError("random and uptimeSeconds must be functions");
  }

  const definitions = [
    {
      name: "ping",
      category: "Bot Info",
      description: "Check whether the MUSHII command layer is responding",
      usage: prefix + "ping",
      execute: () => ({
        text: "🏓 MUSHII CORE command layer is responding.",
        status: "ready"
      })
    },
    {
      name: "uptime",
      aliases: ["runtime"],
      category: "Bot Info",
      description: "Show how long the MUSHII process has been running",
      usage: prefix + "uptime",
      execute: () => {
        const seconds = uptimeSeconds();
        return {
          text: "⏳ MUSHII CORE uptime: " + formatUptime(seconds),
          seconds: Math.floor(seconds)
        };
      }
    },
    {
      name: "calc",
      aliases: ["calculate", "math"],
      category: "Utilities",
      description: "Safely evaluate a basic math expression",
      usage: prefix + "calc <expression>",
      execute: ({ rawArgs }) => {
        if (!rawArgs) {
          return {
            text: "Usage: " + prefix + "calc <expression>",
            error: "missing-expression"
          };
        }
        const result = evaluateMathExpression(rawArgs);
        return {
          text: "🧮 " + rawArgs + " = " + result,
          expression: rawArgs,
          result
        };
      }
    },
    {
      name: "8ball",
      aliases: ["magic8"],
      category: "Fun & Entertainment",
      description: "Ask the magic 8-ball a yes/no question",
      usage: prefix + "8ball <question>",
      execute: ({ rawArgs }) => {
        if (!rawArgs) {
          return {
            text: "Ask a question. Example: " + prefix + "8ball Will today be a good day?",
            error: "missing-question"
          };
        }
        const answer = pick(EIGHT_BALL_RESPONSES, random);
        return {
          text: "🎱 " + answer,
          question: rawArgs,
          answer
        };
      }
    },
    {
      name: "joke",
      aliases: ["jokes"],
      category: "Fun & Entertainment",
      description: "Get a short, family-friendly joke",
      usage: prefix + "joke",
      execute: () => {
        const joke = pick(JOKES, random);
        return {
          text: "😂 " + joke,
          joke
        };
      }
    }
  ];

  const registered = definitions.map((definition) => registry.register(definition));
  registered.push(registry.register(createHelpCommand(registry, { prefix })));
  registered.push(registry.register(createMenuCommand(registry, { prefix })));
  return registered;
}
