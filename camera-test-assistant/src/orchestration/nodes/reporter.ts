// Report generation (Tech Design §5.6 value 4): turn stage results into a
// human-readable markdown narrative. File I/O lives in storage/file-store.ts.

import type { CameraTestState } from "../state.ts";

export function buildReportMarkdown(state: CameraTestState): string {
  const lines: string[] = [];
  lines.push("# Stability Test Report");
  lines.push("");
  lines.push(`- taskId: ${state.taskId}`);
  lines.push(`- workflow: ${state.workflowType}`);
  lines.push(`- target device: ${state.targetDevice}`);
  lines.push(`- firmware: ${state.firmwareVersion}`);
  lines.push("");
  for (const [stage, result] of Object.entries(state.stageResults)) {
    lines.push(`## ${stage}: ${result.status}`);
    if (result.output !== undefined) {
      lines.push("```json");
      lines.push(JSON.stringify(result.output, null, 2));
      lines.push("```");
    }
    lines.push("");
  }
  return lines.join("\n");
}
