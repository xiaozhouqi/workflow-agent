// Unit tests for the rules-only Router (classifier).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyIntent } from "./classifier.ts";

describe("classifyIntent (rules-only router)", () => {
  it("routes stress keywords to stress_test", () => {
    for (const intent of ["做稳定性压测", "run a stress test", "soak 24h", "高低温老化"]) {
      assert.equal(classifyIntent(intent).workflowType, "stress_test");
    }
  });

  it("routes red-line keywords to red_line", () => {
    for (const intent of ["跑红线用例", "标定", "白平衡边界", "red line"]) {
      assert.equal(classifyIntent(intent).workflowType, "red_line");
    }
  });

  it("routes regression keywords to regression", () => {
    for (const intent of ["回归验证", "复现这个 bug", "issue 复现", "regression"]) {
      assert.equal(classifyIntent(intent).workflowType, "regression");
    }
  });

  it("falls back to debug for unknown intents", () => {
    assert.equal(classifyIntent("今天天气怎么样").workflowType, "debug");
  });

  it("assigns high confidence to rule matches and low confidence to fallback", () => {
    assert.equal(classifyIntent("稳定性压测").confidence, 0.99);
    assert.equal(classifyIntent("你好").confidence, 0.1);
  });
});
