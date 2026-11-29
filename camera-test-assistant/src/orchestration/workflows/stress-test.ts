// stress_test workflow, hand-written for the MVP slice (the YAML->TS generator is a
// later slice). Three nodes: parse -> run -> report, where only "run" reaches the pi SDK.

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { piExecutionNode, type PiExecutor } from "../nodes/pi-executor.ts";
import type { FileStore } from "../../storage/file-store.ts";
import type { ErrorRecord, StageResult, WorkflowType } from "../state.ts";

const StateAnnotation = Annotation.Root({
  taskId: Annotation<string>(),
  intent: Annotation<string>(),
  workflowType: Annotation<WorkflowType>(),
  targetDevice: Annotation<string>(),
  firmwareVersion: Annotation<string>(),
  currentStage: Annotation<string>(),
  stageResults: Annotation<Record<string, StageResult>>({
    reducer: (current, update) => ({ ...current, ...update }),
    default: () => ({}),
  }),
  workDir: Annotation<string>(),
  logDir: Annotation<string>(),
  reportPath: Annotation<string | undefined>(),
  errorHistory: Annotation<ErrorRecord[]>({
    reducer: (current, update) => [...current, ...update],
    default: () => [],
  }),
  startTime: Annotation<number>(),
  updateTime: Annotation<number>(),
});

type GraphState = typeof StateAnnotation.State;

const DEVICE_RE = /(?:设备|机型|device)[:：\s]*([A-Za-z0-9\-_]+)/i;
const FIRMWARE_RE = /(?:固件|firmware|fw)[:：\s]*([A-Za-z0-9.\-_]+)/i;

function parseNode(state: GraphState): Partial<GraphState> {
  const device = DEVICE_RE.exec(state.intent)?.[1];
  const firmware = FIRMWARE_RE.exec(state.intent)?.[1];
  const now = Date.now();
  const stage: StageResult = {
    stage: "parse",
    status: "passed",
    startedAt: now,
    finishedAt: now,
    output: { device, firmware },
  };
  return {
    targetDevice: device ?? state.targetDevice,
    firmwareVersion: firmware ?? state.firmwareVersion,
    currentStage: "parse",
    stageResults: { parse: stage },
  };
}

function runGoal(state: GraphState): string {
  return (
    `Run a stability test for device "${state.targetDevice}" (firmware ${state.firmwareVersion}). ` +
    `This is a simulated run for the MVP slice. Reply with a single short paragraph summarising the ` +
    `(simulated) result and end with a one-line PASS or FAIL conclusion.`
  );
}

function runNode(executor: PiExecutor) {
  return async (state: GraphState): Promise<Partial<GraphState>> => {
    const startedAt = Date.now();
    const result = await executor({ cwd: state.workDir, goal: runGoal(state) });
    const finishedAt = Date.now();
    const stage: StageResult = result.ok
      ? { stage: "run", status: "passed", startedAt, finishedAt, output: { summary: result.summary } }
      : { stage: "run", status: "failed", startedAt, finishedAt, output: { error: result.error } };
    const partial: Partial<GraphState> = {
      currentStage: "run",
      stageResults: { run: stage },
    };
    if (!result.ok) {
      partial.errorHistory = [{ node: "run", error: result.error ?? "unknown", retryCount: 0 }];
    }
    return partial;
  };
}

function reportNode(store: FileStore) {
  return async (state: GraphState): Promise<Partial<GraphState>> => {
    const reportPath = store.reportPath(state.taskId);
    const now = Date.now();
    const stage: StageResult = {
      stage: "report",
      status: "passed",
      startedAt: now,
      finishedAt: now,
      output: { reportPath },
    };
    const next: GraphState = {
      ...state,
      currentStage: "report",
      reportPath,
      stageResults: { ...state.stageResults, report: stage },
      updateTime: now,
    };
    await store.writeReport(next);
    await store.writeState(next);
    return {
      currentStage: "report",
      reportPath,
      stageResults: { report: stage },
      updateTime: now,
    };
  };
}

export function stressTestGraph(store: FileStore, executor: PiExecutor = piExecutionNode) {
  return new StateGraph(StateAnnotation)
    .addNode("parse", parseNode)
    .addNode("run", runNode(executor))
    .addNode("report", reportNode(store))
    .addEdge(START, "parse")
    .addEdge("parse", "run")
    .addEdge("run", "report")
    .addEdge("report", END)
    .compile();
}
