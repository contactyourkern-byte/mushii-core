import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const probe = "MUSHII_TEST_ENV_FILE_PROBE";

function runNodeWithEnvFile(filePath, extraEnv = {}) {
  return spawnSync(
    process.execPath,
    [
      "--env-file-if-exists=" + filePath,
      "--input-type=module",
      "-e",
      "process.stdout.write(process.env." + probe + " || '')"
    ],
    {
      encoding: "utf8",
      env: { ...process.env, ...extraEnv }
    }
  );
}

test("loads values from an existing optional env file", () => {
  const directory = mkdtempSync(join(tmpdir(), "mushii-env-file-"));
  const envPath = join(directory, ".env");
  const childEnv = { ...process.env };
  delete childEnv[probe];

  try {
    writeFileSync(envPath, probe + "=from-file\n", "utf8");
    const result = runNodeWithEnvFile(envPath, childEnv);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "from-file");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("existing process environment values take precedence over env file values", () => {
  const directory = mkdtempSync(join(tmpdir(), "mushii-env-precedence-"));
  const envPath = join(directory, ".env");

  try {
    writeFileSync(envPath, probe + "=from-file\n", "utf8");
    const result = runNodeWithEnvFile(envPath, { [probe]: "from-process" });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "from-process");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("an absent optional env file does not prevent Node from starting", () => {
  const directory = mkdtempSync(join(tmpdir(), "mushii-env-missing-"));
  const envPath = join(directory, "not-created.env");

  try {
    const result = spawnSync(
      process.execPath,
      ["--env-file-if-exists=" + envPath, "-e", "process.stdout.write('started')"],
      { encoding: "utf8" }
    );

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "started");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
