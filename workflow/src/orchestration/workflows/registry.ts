// Workflow registry: maps a workflow type to its compiled graph.

import { stressTestGraph } from "./stress-test.ts";
import type { FileStore } from "../../storage/file-store.ts";
import type { WorkflowType } from "../state.ts";

export function buildWorkflow(
  workflowType: WorkflowType,
  store: FileStore,
): ReturnType<typeof stressTestGraph> {
  switch (workflowType) {
    case "stress_test":
      return stressTestGraph(store);
    default:
      throw new Error(`workflow "${workflowType}" is not implemented in this slice`);
  }
}
