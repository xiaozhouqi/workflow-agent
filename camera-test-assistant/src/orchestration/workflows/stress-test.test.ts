// Integration test for the stress_test graph wiring, using a fake pi executor
// so the test is deterministic and needs no model or network.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { FileStore } from "../../storage/file-store.ts";
import type { PiExecutor, PiTaskRequest } from "../nodes/pi-executor.ts";
import type { CameraTestState } from "../state.ts";
import { stressTestGraph } from "./stress-test.ts";

const tempDirs: string[] = [];

async function makeStore(): Promise<FileStore> {
  const root = await mkdtemp(join(tmpdir(), "camera-graph-"));
  tempDirs.push(root);
  return new FileStore(root);
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function initialState(store: FileStore): CameraTestState {
  return {
    taskId: "t1",
    intent: "对设备 CAM-001 固件 1.2.3 做稳定性压测",
    workflowType: "stress_test",
    targetDevice: "CAM-001",
    firmwareVersion: "unknown",
    currentStage: "parse",
    stageResults: {},
    workDir: store.workDir("t1"),
    logDir: store.logDir("t1"),
    reportPath: undefined,
    errorHistory: [],
    startTime: Date.now(),
    updateTime: Date.now(),
  };
}

const fakeExecutor: PiExecutor = async (req: PiTaskRequest) => ({
  ok: true,
  summary: `fake run summary for ${req.cwd}`,
});

describe("stressTestGraph", () => {
  it("runs parse -> run -> report and writes report.md + state.json", async () => {
    const store = await makeStore();
    await store.createTask("t1");
    const graph = stressTestGraph(store, fakeExecutor);
    const final = await graph.invoke(initialState(store));

    assert.deepEqual(Object.keys(final.stageResults).sort(), ["parse", "report", "run"]);
    assert.equal(final.stageResults.run.status, "passed");
    assert.equal((final.stageResults.parse.output as { device?: string }).device, "CAM-001");
    assert.equal((final.stageResults.parse.output as { firmware?: string }).firmware, "1.2.3");

    const report = await readFile(store.reportPath("t1"), "utf8");
    assert.match(report, /fake run summary/);
    assert.match(report, /target device: CAM-001/);

    const state = await readFile(join(store.taskDir("t1"), "state.json"), "utf8");
    assert.match(state, /"currentStage": "report"/);
  });

  it("records a failed run in errorHistory", async () => {
    const store = await makeStore();
    await store.createTask("t1");
    const failingExecutor: PiExecutor = async () => ({ ok: false, summary: "", error: "boom" });
    const graph = stressTestGraph(store, failingExecutor);
    const final = await graph.invoke(initialState(store));

    assert.equal(final.stageResults.run.status, "failed");
    assert.equal(final.errorHistory.length, 1);
    assert.equal(final.errorHistory[0].node, "run");
    assert.equal(final.errorHistory[0].error, "boom");
  });
});
