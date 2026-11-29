// Unit tests for the file-as-truth store.

import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import type { CameraTestState } from "../orchestration/state.ts";
import { FileStore } from "./file-store.ts";

const tempDirs: string[] = [];

async function makeStore(): Promise<FileStore> {
  const root = await mkdtemp(join(tmpdir(), "camera-test-"));
  tempDirs.push(root);
  return new FileStore(root);
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function makeState(overrides: Partial<CameraTestState> = {}): CameraTestState {
  return {
    taskId: "t1",
    intent: "对设备 CAM-001 做稳定性压测",
    workflowType: "stress_test",
    targetDevice: "CAM-001",
    firmwareVersion: "1.2.3",
    currentStage: "report",
    stageResults: {
      parse: { stage: "parse", status: "passed", output: { device: "CAM-001" } },
      report: { stage: "report", status: "passed" },
    },
    workDir: "/tmp/work",
    logDir: "/tmp/log",
    errorHistory: [],
    startTime: 0,
    updateTime: 0,
    ...overrides,
  };
}

describe("FileStore", () => {
  it("creates the task directory skeleton", async () => {
    const store = await makeStore();
    await store.createTask("t1");
    await access(store.workDir("t1"));
    await access(store.logDir("t1"));
    await access(join(store.taskDir("t1"), "report"));
  });

  it("writes state.json with the full state", async () => {
    const store = await makeStore();
    await store.createTask("t1");
    const state = makeState();
    await store.writeState(state);
    const raw = await readFile(join(store.taskDir("t1"), "state.json"), "utf8");
    assert.deepEqual(JSON.parse(raw), state);
  });

  it("writes report.md with the stage sections", async () => {
    const store = await makeStore();
    await store.createTask("t1");
    const state = makeState();
    const path = await store.writeReport(state);
    const raw = await readFile(path, "utf8");
    assert.match(raw, /# Stability Test Report/);
    assert.match(raw, /target device: CAM-001/);
    assert.match(raw, /## parse: passed/);
  });
});
