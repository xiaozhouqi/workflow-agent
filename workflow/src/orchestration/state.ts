// CameraTestState: the single typed state carried through every workflow graph.

export type WorkflowType = "stress_test" | "red_line" | "regression" | "debug";

export type StageStatus = "pending" | "running" | "passed" | "failed" | "skipped";

export interface StageResult {
  stage: string;
  status: StageStatus;
  output?: unknown;
  startedAt?: number;
  finishedAt?: number;
  rawLog?: string;
}

export interface ErrorRecord {
  node: string;
  error: string;
  retryCount: number;
}

export interface CameraTestState {
  taskId: string;
  intent: string;
  workflowType: WorkflowType;
  targetDevice: string;
  firmwareVersion: string;
  currentStage: string;
  stageResults: Record<string, StageResult>;
  workDir: string;
  logDir: string;
  reportPath?: string;
  errorHistory: ErrorRecord[];
  startTime: number;
  updateTime: number;
}

export interface TaskClassification {
  workflowType: WorkflowType;
  target: string;
  priority: "P0" | "P1" | "P2";
  confidence: number;
  constraints: Record<string, string>;
}
