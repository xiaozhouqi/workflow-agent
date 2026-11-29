// Rules-only Router (Tech Design §5.1 layer 1): keyword/regex -> workflow type.
// The LLM backfill and confidence-gated clarification are later slices.

import type { TaskClassification, WorkflowType } from "../state.ts";

const STRESS_RE = /压测|老化|高低温|功耗|稳定性|soak|stress|stability/i;
const RED_LINE_RE = /红线|标定|白平衡|对焦边界|曝光边界|red.?line/i;
const REGRESSION_RE = /回归|bug|复现|issue|缺陷|regression/i;

interface Rule {
  workflowType: WorkflowType;
  re: RegExp;
}

const RULES: Rule[] = [
  { workflowType: "stress_test", re: STRESS_RE },
  { workflowType: "red_line", re: RED_LINE_RE },
  { workflowType: "regression", re: REGRESSION_RE },
];

export function classifyIntent(intent: string): TaskClassification {
  for (const rule of RULES) {
    if (rule.re.test(intent)) {
      return {
        workflowType: rule.workflowType,
        target: intent,
        priority: "P1",
        confidence: 0.99,
        constraints: {},
      };
    }
  }
  return {
    workflowType: "debug",
    target: intent,
    priority: "P2",
    confidence: 0.1,
    constraints: {},
  };
}
