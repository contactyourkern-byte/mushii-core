import { readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { extname, join, relative } from "node:path";

const ROOTS = ["src", "test", "session-portal", "scripts"];

async function collectJavaScriptFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...await collectJavaScriptFiles(path));
    } else if (entry.isFile() && extname(entry.name) === ".js") {
      files.push(path);
    }
  }

  return files;
}

async function main() {
  const files = [];

  for (const root of ROOTS) {
    try {
      files.push(...await collectJavaScriptFiles(root));
    } catch (error) {
      if (error?.code === "ENOENT") continue;
      throw error;
    }
  }

  files.sort();

  if (files.length === 0) {
    throw new Error("No JavaScript files were found in the configured source roots.");
  }

  let failed = false;

  for (const file of files) {
    const result = spawnSync(process.execPath, ["--check", file], {
      stdio: "inherit"
    });

    if (result.error) {
      process.stderr.write("Could not check " + file + ": " + result.error.message + "\n");
      failed = true;
    } else if (result.status !== 0) {
      failed = true;
    }
  }

  if (failed) {
    process.exitCode = 1;
    return;
  }

  process.stdout.write("Syntax check passed for " + files.length + " JavaScript files.\n");
}

main().catch((error) => {
  process.stderr.write("Syntax check failed: " + error.message + "\n");
  process.exitCode = 1;
});
