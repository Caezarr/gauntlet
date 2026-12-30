import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PIPELINES,
  agentsForMode,
  buildStopReason,
  countCanonicalBugs,
  designStopReason,
  detectPlateau,
  qualityScoreBounds,
  securityTargetMet,
  validateAggregation,
  validateBugReport,
  validateValidationMessage,
  validatorGate,
} from "../src/protocol.js";
import type { BugAggregation, BugReport, ValidationMessage } from "../src/types.js";

const design = (total: number, plateau = false) => ({
  scores: { design_quality: 0, originality: 0, craft: 0, functionality: 0, total },
  plateau,
});

describe("pipeline wiring", () => {
  it("every mode starts with a producer and the Validator gates every write path", () => {
    for (const mode of ["review", "security"] as const) {
      const stages = PIPELINES[mode];
      const gateIdx = stages.findIndex((s) => s.agent === "validator" && s.phase === "validate");
      const implIdx = stages.findIndex((s) => s.agent === "implementer");
      assert.ok(gateIdx >= 0 && gateIdx < implIdx, `${mode}: validator must precede implementer`);
      assert.ok(stages.slice(implIdx).every((s) => s.gated), `${mode}: post-gate stages are gated`);
      assert.equal(stages.at(-1)!.emits[0], "RECHECK");
    }
  });

  it("no mode lets the implementer run in design/build/bugfinder", () => {
    for (const mode of ["design", "build", "bugfinder"] as const) {
      assert.ok(!agentsForMode(mode).includes("implementer"));
    }
  });

  it("bugfinder fans out testers in parallel, then a single aggregator", () => {
    const [testers, aggregator] = PIPELINES.bugfinder;
    assert.equal(testers!.parallel, true);
    assert.equal(aggregator!.agent, "aggregator");
    assert.ok(!aggregator!.parallel);
  });

  it("security re-audits with the auditor, review rechecks with the validator", () => {
    assert.equal(PIPELINES.security.at(-1)!.agent, "auditor");
    assert.equal(PIPELINES.review.at(-1)!.agent, "validator");
  });

  it("agentsForMode deduplicates roles used twice", () => {
    assert.deepEqual(agentsForMode("review"), ["reviewer", "validator", "implementer"]);
  });
});

describe("design stop conditions", () => {
  it("stops on target first", () => assert.equal(designStopReason(design(32, true), 15, 15), "target"));
  it("then on plateau", () => assert.equal(designStopReason(design(29, true), 2, 15), "plateau"));
  it("then on max iterations", () => assert.equal(designStopReason(design(20), 15, 15), "max"));
  it("otherwise continues", () => assert.equal(designStopReason(design(31), 3, 15), null));
});

describe("detectPlateau", () => {
  it("needs three iterations", () => assert.equal(detectPlateau([30, 30]), false));
  it("three totals within ±1 at ≥ 28", () => assert.equal(detectPlateau([20, 29, 30, 29]), true));
  it("spread of 2 is not a plateau", () => assert.equal(detectPlateau([28, 30, 29]), false));
  it("flat but below the floor is not a plateau", () => assert.equal(detectPlateau([27, 27, 27]), false));
});

describe("build stop conditions", () => {
  it("passed wins regardless of score", () => assert.equal(buildStopReason({ passed: true, score: 2 }, 1, 5), "target"));
  it("score ≥ 8 is a pass", () => assert.equal(buildStopReason({ passed: false, score: 8 }, 1, 5), "target"));
  it("max sprints", () => assert.equal(buildStopReason({ passed: false, score: 7 }, 5, 5), "max"));
  it("continues", () => assert.equal(buildStopReason({ passed: false, score: 7 }, 2, 5), null));
});

describe("security target", () => {
  it("risk ≤ 3 meets the target", () => {
    assert.equal(securityTargetMet(3), true);
    assert.equal(securityTargetMet(4), false);
  });
});

describe("Validator gate", () => {
  const msg = (approved: number[], rejected: number[], ready: boolean): ValidationMessage => ({
    type: "VALIDATION",
    approved: approved.map((index) => ({ index, reason: "ok" })),
    rejected: rejected.map((index) => ({ index, reason: "no" })),
    ready_to_implement: ready,
    notes: "",
  });

  it("closed when nothing is approved — implementer must not run", () => {
    assert.deepEqual(validatorGate(msg([], [1, 2], false)), { open: false, approvedIndices: [] });
  });

  it("open with exactly the approved indices", () => {
    assert.deepEqual(validatorGate(msg([1, 3], [2], true)), { open: true, approvedIndices: [1, 3] });
  });

  it("accepts a well-formed message", () => {
    assert.deepEqual(validateValidationMessage(msg([1, 3], [2], true), 3), []);
  });

  it("rejects ready_to_implement that contradicts the decisions", () => {
    assert.match(validateValidationMessage(msg([], [1], true), 1).join(), /ready_to_implement/);
  });

  it("rejects an index both approved and rejected", () => {
    assert.match(validateValidationMessage(msg([1], [1], true), 1).join(), /both approved and rejected/);
  });

  it("rejects indices outside the findings list", () => {
    assert.match(validateValidationMessage(msg([4], [], true), 3).join(), /outside findings/);
  });

  it("accepts a complete classification of every finding, including zero findings", () => {
    assert.deepEqual(validateValidationMessage(msg([], [], false), 0), []);
    assert.deepEqual(validateValidationMessage(msg([], [1, 2], false), 2), []);
  });

  it("rejects partial evidence: unclassified findings must not open the gate", () => {
    const errors = validateValidationMessage(msg([1], [], true), 3);
    assert.ok(errors.some((e) => /finding 2 was not approved or rejected/.test(e)), errors.join("; "));
    assert.ok(errors.some((e) => /finding 3 was not approved or rejected/.test(e)), errors.join("; "));
    // The structural check fails, even though validatorGate would open on the one approval.
    assert.equal(validatorGate(msg([1], [], true)).open, true);
  });

  it("rejects an approval or rejection with an empty reason (no evidence)", () => {
    const blank = (index: number, reason: string): ValidationMessage => ({
      type: "VALIDATION",
      approved: [{ index, reason }],
      rejected: [],
      ready_to_implement: true,
      notes: "",
    });
    for (const reason of ["", "   "]) {
      const errors = validateValidationMessage(blank(1, reason), 1);
      assert.ok(
        errors.some((e) => /missing evidence/.test(e)),
        `reason=${JSON.stringify(reason)}: ${errors.join("; ")}`,
      );
    }
  });

  it("returns errors instead of throwing when approved or rejected is missing", () => {
    const errors = validateValidationMessage(
      { type: "VALIDATION", ready_to_implement: false, notes: "" } as ValidationMessage,
      1,
    );
    assert.ok(errors.some((e) => /must be arrays/.test(e)), errors.join("; "));
  });
});

describe("bugfinder aggregation", () => {
  const bug = (id: string, severity: "critical" | "major" | "minor", duplicate_of?: string) => ({
    id,
    severity,
    area: "api" as const,
    title: id,
    description: "",
    steps_to_reproduce: "",
    expected: "",
    actual: "",
    duplicate_of,
  });

  const report = (over: Partial<BugAggregation> = {}): BugAggregation => ({
    type: "BUG_AGGREGATION",
    areas_tested: ["api", "data"],
    bugs: [bug("api-1", "major"), bug("data-2", "major", "api-1"), bug("api-3", "minor")],
    total_bugs: 2,
    critical: 0,
    major: 1,
    minor: 1,
    quality_score: 7,
    summary: "",
    ...over,
  });

  it("counts canonical bugs only", () => {
    assert.deepEqual(countCanonicalBugs(report().bugs), { critical: 0, major: 1, minor: 1, total: 2 });
  });

  it("a consistent report has no errors", () => assert.deepEqual(validateAggregation(report()), []));

  it("flags duplicates counted in totals", () => {
    const errors = validateAggregation(report({ total_bugs: 3, major: 2 }));
    assert.ok(errors.some((e) => e.startsWith("total_bugs")));
    assert.ok(errors.some((e) => e.startsWith("major")));
  });

  it("flags a duplicate pointing at a non-canonical id", () => {
    const r = report({ bugs: [bug("api-1", "major"), bug("data-2", "major", "ghost")] , total_bugs: 1, minor: 0 });
    assert.ok(validateAggregation(r).some((e) => e.includes('"ghost"')));
  });

  it("flags bugs from areas that were not tested", () => {
    const r = report({ areas_tested: ["data"] });
    assert.ok(validateAggregation(r).some((e) => e.includes('area "api"')));
  });

  it("flags a quality score outside the rubric band", () => {
    assert.ok(validateAggregation(report({ quality_score: 9 })).some((e) => e.startsWith("quality_score")));
  });

  it("flags an unknown severity instead of scoring the report as clean", () => {
    const r = report({
      bugs: [{ ...bug("api-1", "minor"), severity: "high" as "minor" }],
      total_bugs: 1,
      major: 0,
      minor: 0,
      quality_score: 10,
    });
    const errors = validateAggregation(r);
    assert.ok(
      errors.some((e) => e.includes("unknown severity") && e.includes("high")),
      errors.join("; "),
    );
  });

  it("accepts a genuine empty report (zero findings, score 10)", () => {
    assert.deepEqual(
      validateAggregation(
        report({ bugs: [], total_bugs: 0, critical: 0, major: 0, minor: 0, quality_score: 10 }),
      ),
      [],
    );
  });

  it("returns errors instead of throwing when bugs is missing or not an array", () => {
    for (const bugs of [undefined, null, "nope"]) {
      const errors = validateAggregation(report({ bugs: bugs as never }));
      assert.ok(
        errors.some((e) => /bugs must be an array/.test(e)),
        `bugs=${String(bugs)}: ${errors.join("; ")}`,
      );
    }
  });

  it("returns errors instead of throwing when areas_tested is missing", () => {
    const errors = validateAggregation(report({ areas_tested: undefined as never }));
    assert.ok(errors.some((e) => /areas_tested must be an array/.test(e)), errors.join("; "));
  });

  it("rejects NaN / non-integer quality_score instead of treating it as in-band", () => {
    const nanErrors = validateAggregation(report({ quality_score: Number.NaN }));
    assert.ok(
      nanErrors.some((e) => /quality_score/.test(e) && /not an integer/.test(e)),
      nanErrors.join("; "),
    );
    const fracErrors = validateAggregation(report({ quality_score: 6.5 }));
    assert.ok(
      fracErrors.some((e) => /quality_score/.test(e) && /not an integer/.test(e)),
      fracErrors.join("; "),
    );
  });

  it("flags duplicate bug ids", () => {
    const r = report({
      bugs: [bug("api-1", "minor"), bug("api-1", "minor")],
      total_bugs: 2,
      major: 0,
      minor: 2,
      quality_score: 8,
    });
    const errors = validateAggregation(r);
    assert.ok(errors.some((e) => e.includes("api-1") && /duplicate id/.test(e)), errors.join("; "));
  });

  it("rubric bands", () => {
    assert.deepEqual(qualityScoreBounds({ critical: 0, major: 0, minor: 0 }), [10, 10]);
    assert.deepEqual(qualityScoreBounds({ critical: 0, major: 0, minor: 4 }), [8, 9]);
    assert.deepEqual(qualityScoreBounds({ critical: 0, major: 0, minor: 9 }), [8, 8]);
    assert.deepEqual(qualityScoreBounds({ critical: 0, major: 3, minor: 0 }), [6, 7]);
    assert.deepEqual(qualityScoreBounds({ critical: 0, major: 4, minor: 0 }), [4, 5]);
    assert.deepEqual(qualityScoreBounds({ critical: 1, major: 0, minor: 0 }), [0, 5]);
  });
});

describe("specialist BUG_REPORT", () => {
  const specialist = (over: Partial<BugReport> = {}): BugReport => ({
    type: "BUG_REPORT",
    area: "ui",
    bugs: [],
    total: 0,
    coverage_notes: "smoke",
    ...over,
  });

  it("accepts a genuine empty report (zero findings)", () => {
    assert.deepEqual(validateBugReport(specialist()), []);
  });

  it("rejects a claimed total when the bugs list is empty", () => {
    const errors = validateBugReport(specialist({ total: 3 }));
    assert.ok(errors.some((e) => e.startsWith("total:")), errors.join("; "));
  });

  it("returns errors instead of throwing when bugs is missing or not an array", () => {
    for (const bugs of [undefined, null, "nope"]) {
      const errors = validateBugReport(specialist({ bugs: bugs as never }));
      assert.ok(errors.some((e) => /bugs must be an array/.test(e)), errors.join("; "));
    }
  });

  it("rejects an unknown area and empty ids", () => {
    const errors = validateBugReport(
      specialist({
        area: "frontend" as "ui",
        bugs: [
          {
            id: "  ",
            severity: "minor",
            title: "layout",
            description: "",
            steps_to_reproduce: "",
            expected: "",
            actual: "",
          },
        ],
        total: 1,
      }),
    );
    assert.ok(errors.some((e) => /area "frontend"/.test(e)), errors.join("; "));
    assert.ok(errors.some((e) => /missing a non-empty id/.test(e)), errors.join("; "));
  });
});
