// piExecutionNode: the single anti-corruption wrapper over the pi coding-agent SDK.
// Graph code calls this node; nothing else in the product imports pi internals.

import { createAgentSession, SessionManager, type AgentSession } from "@earendil-works/pi-coding-agent";

export interface PiTaskRequest {
  /** Task working directory (tasks/{taskId}/env). */
  cwd: string;
  /** The goal passed to the agent for this node. */
  goal: string;
}

export interface PiTaskResult {
  ok: boolean;
  summary: string;
  error?: string;
}

/** The seam the graph depends on: run one pi task and return its result. */
export type PiExecutor = (req: PiTaskRequest) => Promise<PiTaskResult>;

export async function piExecutionNode(req: PiTaskRequest): Promise<PiTaskResult> {
  const { session } = await createAgentSession({
    cwd: req.cwd,
    sessionManager: SessionManager.inMemory(req.cwd),
  });
  try {
    await session.prompt(req.goal);
    return { ok: true, summary: summarize(session) };
  } catch (error) {
    return { ok: false, summary: "", error: error instanceof Error ? error.message : String(error) };
  } finally {
    session.dispose();
  }
}

/** The last assistant message's text content, or "" when the model produced none. */
function summarize(session: AgentSession): string {
  const messages = session.messages;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.role === "assistant") {
      return message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n")
        .trim();
    }
  }
  return "";
}
