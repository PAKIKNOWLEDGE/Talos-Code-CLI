import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { withConfigFileLockSync } from "../src/config-file-lock.js";

const tsxCli = createRequire(import.meta.url).resolve("tsx/cli");
const sourceRoot = new URL("../src/", import.meta.url);

let workspace: string;
let childPath: string;
let dataDir: string;
let configPath: string;
let startPath: string;

// A separate process is the only way to observe an inter-process lock, so the
// writer below is generated at runtime and executed through tsx. Every writer
// waits on a shared start file so all of them reach the document together: a
// missing lock then loses fields instead of passing by luck.
const childSource = `
import fs from "node:fs";
import { withConfigFileLockSync } from ${JSON.stringify(new URL("config-file-lock.ts", sourceRoot).href)};
import { writePrivateConfigFileSync } from ${JSON.stringify(new URL("private-config-file.ts", sourceRoot).href)};

const [, , mode, configPath, argument, holdMs, startPath] = process.argv;
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

if (mode === "hold") {
  withConfigFileLockSync(configPath, () => {
    process.stdout.write("locked\\n");
    sleep(Number(argument));
  });
} else {
  process.stdout.write("ready\\n");
  const deadline = Date.now() + 20_000;
  while (!fs.existsSync(startPath)) {
    if (Date.now() > deadline) {
      process.stderr.write("start file never appeared\\n");
      process.exit(1);
    }
    sleep(2);
  }
  withConfigFileLockSync(configPath, () => {
    const document = JSON.parse(fs.readFileSync(configPath, "utf8") || "{}");
    sleep(Number(holdMs));
    document[argument] = true;
    writePrivateConfigFileSync(configPath, JSON.stringify(document));
  });
}
`;

interface ChildRun {
  readonly exited: Promise<number | null>;
  readonly output: { stdout: string; stderr: string };
}

function spawnChild(mode: "write" | "hold", ...extra: string[]): ChildRun {
  const child = spawn(process.execPath, [tsxCli, childPath, mode, configPath, ...extra], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const output = { stdout: "", stderr: "" };
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    output.stdout += chunk;
  });
  child.stderr.on("data", (chunk: string) => {
    output.stderr += chunk;
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  return { exited, output };
}

const delay = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function waitFor(run: ChildRun, token: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (!run.output.stdout.includes(token)) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${token}: ${run.output.stderr}`);
    }
    await delay(5);
  }
}

function readDocument(): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(configPath, "utf8")) as Record<string, unknown>;
}

function temporaryFiles(): string[] {
  return fs.readdirSync(dataDir).filter((entry) => entry.includes("config-tmp"));
}

beforeEach(() => {
  workspace = fs.mkdtempSync(join(os.tmpdir(), "config-concurrency-"));
  childPath = join(workspace, "writer.mts");
  fs.writeFileSync(childPath, childSource);
  dataDir = join(workspace, "profile");
  fs.mkdirSync(dataDir);
  configPath = join(dataDir, "config.yaml");
  startPath = join(workspace, "start");
  fs.writeFileSync(configPath, "{}\n");
});

afterAll(() => {
  fs.rmSync(workspace, { recursive: true, force: true });
});

describe("concurrent config writes", () => {
  it("keeps every field when separate processes modify the same document", async () => {
    const keys = ["alpha", "beta", "gamma", "delta"];
    const runs = keys.map((key) => spawnChild("write", key, "10", startPath));
    await Promise.all(runs.map((run) => waitFor(run, "ready\n")));
    fs.writeFileSync(startPath, "");
    const codes = await Promise.all(runs.map((run) => run.exited));
    for (const [index, code] of codes.entries()) {
      expect(code, runs[index]?.output.stderr).toBe(0);
    }
    expect(Object.keys(readDocument()).sort()).toEqual([...keys].sort());
    expect(temporaryFiles()).toEqual([]);
  }, 30_000);

  it("waits for a process that already holds the lock", async () => {
    const holder = spawnChild("hold", "120");
    await waitFor(holder, "locked\n");
    const startedAt = Date.now();
    withConfigFileLockSync(configPath, () => undefined);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(60);
    expect(await holder.exited).toBe(0);
  }, 30_000);
});
