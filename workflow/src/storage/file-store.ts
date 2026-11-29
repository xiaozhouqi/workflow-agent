// File-as-truth store (Tech Design §5.4): each task is one directory under tasks/.
// Writes are atomic (temp file + rename) so a crash never leaves a half-written file.

import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildReportMarkdown } from "../orchestration/nodes/reporter.ts";
import type { CameraTestState } from "../orchestration/state.ts";

export class FileStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  taskDir(taskId: string): string {
    return join(this.root, taskId);
  }

  workDir(taskId: string): string {
    return join(this.taskDir(taskId), "env");
  }

  logDir(taskId: string): string {
    return join(this.taskDir(taskId), "logs");
  }

  reportPath(taskId: string): string {
    return join(this.taskDir(taskId), "report", "report.md");
  }

  /** Create the per-task directory skeleton (env/, logs/, report/). */
  async createTask(taskId: string): Promise<void> {
    await mkdir(this.workDir(taskId), { recursive: true });
    await mkdir(this.logDir(taskId), { recursive: true });
    await mkdir(join(this.taskDir(taskId), "report"), { recursive: true });
  }

  /** Write the authoritative state snapshot (tasks/{taskId}/state.json). */
  async writeState(state: CameraTestState): Promise<void> {
    await writeTextAtomic(join(this.taskDir(state.taskId), "state.json"), `${JSON.stringify(state, null, 2)}\n`);
  }

  /** Write the final report and return its path. */
  async writeReport(state: CameraTestState): Promise<string> {
    const path = this.reportPath(state.taskId);
    await writeTextAtomic(path, buildReportMarkdown(state));
    return path;
  }
}

async function writeTextAtomic(path: string, text: string): Promise<void> {
  const temp = `${path}.tmp`;
  await writeFile(temp, text, "utf8");
  await rename(temp, path);
}
