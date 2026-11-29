// CLI entry: submit a stability-test intent -> rules Router -> stress_test graph -> report.

import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { classifyIntent } from "./orchestration/nodes/classifier.ts";
import { buildWorkflow } from "./orchestration/workflows/registry.ts";
import type { CameraTestState } from "./orchestration/state.ts";
import { FileStore } from "./storage/file-store.ts";

const TASKS_ROOT = resolve(process.cwd(), "tasks");

async function main(): Promise<void> {
  const intent = process.argv.slice(2).join(" ").trim();
  if (!intent) {
    console.error("usage: npm start -- <stability-test intent>");
    process.exitCode = 1;
    return;
  }

  const classification = classifyIntent(intent);
  console.log(`classification=${classification.workflowType}`);
  if (classification.workflowType !== "stress_test") {
    console.log("only stress_test is implemented in this slice; nothing to run");
    return;
  }

  const store = new FileStore(TASKS_ROOT);
  const taskId = randomUUID();
  await store.createTask(taskId);

  const initialState: CameraTestState = {
    taskId,
    intent,
    workflowType: classification.workflowType,
    targetDevice: classification.target,
    firmwareVersion: "unknown",
    currentStage: "parse",
    stageResults: {},
    workDir: store.workDir(taskId),
    logDir: store.logDir(taskId),
    reportPath: undefined,
    errorHistory: [],
    startTime: Date.now(),
    updateTime: Date.now(),
  };

  const graph = buildWorkflow(classification.workflowType, store);
  const finalState = await graph.invoke(initialState);

  console.log(`taskId=${finalState.taskId}`);
  console.log(`classification=${finalState.workflowType}`);
  console.log(`stages=${Object.keys(finalState.stageResults).join(",")}`);
  console.log(`report=${finalState.reportPath ?? "(missing)"}`);
}

await main();
