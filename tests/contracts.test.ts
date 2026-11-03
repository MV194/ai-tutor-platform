import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assessmentSchema,
  questionsSchema,
  validateAnalysis,
  validateSourceReferences,
} from "../shared/contracts";
import { validateFile, MAX_FILE_BYTES } from "../server/files";
const id = "5f37cbf7-d026-4226-84b8-109db32c769f";
const question = { id, rubric: "", ambiguity: "", maximum_marks: 5 };
const feedback = {
  questionId: id,
  correctnessStatus: "correct",
  confidence: "medium",
  studentApproachSummary: "A valid alternative method.",
  correctElements: ["Valid reasoning"],
  firstIncorrectStep: null,
  errorFindings: [],
  missingSteps: [],
  correctedSolution: "Same result by a different route",
  rubricAlignment: "No rubric supplied",
  gradingUncertainty: "No official estimate possible",
  estimatedDeduction: null,
  conceptTags: ["derivatives"],
  recommendedPractice: [],
};
test("accepts a valid alternative method without requiring teacher text similarity", () => {
  assert.equal(
    validateAnalysis({ feedback: [feedback] }, [question]).feedback[0]
      .correctnessStatus,
    "correct",
  );
});
test("rejects unsupported deductions without a rubric", () => {
  assert.throws(() =>
    validateAnalysis({ feedback: [{ ...feedback, estimatedDeduction: 2 }] }, [
      question,
    ]),
  );
});
test("accepts bounded rubric-supported estimate while retaining uncertainty", () => {
  assert.equal(
    validateAnalysis({ feedback: [{ ...feedback, estimatedDeduction: 2 }] }, [
      { ...question, rubric: "2 marks for simplification" },
    ]).feedback[0].estimatedDeduction,
    2,
  );
});
test("rejects ambiguous-source high confidence", () =>
  assert.throws(() =>
    validateAnalysis({ feedback: [{ ...feedback, confidence: "high" }] }, [
      { ...question, ambiguity: "Unreadable numerator" },
    ]),
  ));
test("rejects missing, duplicate, and foreign question results", () => {
  for (const value of [
    [],
    [feedback, feedback],
    [{ ...feedback, questionId: "69276343-dd46-490c-a3a4-ac78cd202c5a" }],
  ])
    assert.throws(() => validateAnalysis({ feedback: value }, [question]));
});
test("rejects contradictory correctness and malformed output", () => {
  assert.throws(() =>
    validateAnalysis(
      { feedback: [{ ...feedback, firstIncorrectStep: "wrong line" }] },
      [question],
    ),
  );
  assert.throws(() =>
    validateAnalysis({ feedback: [{ ...feedback, confidence: 0.97 }] }, [
      question,
    ]),
  );
});
test("validates marks and assessment metadata", () => {
  assert.throws(() =>
    assessmentSchema.parse({
      title: " ",
      subject: "Math",
      assessment_type: "Test",
    }),
  );
  assert.throws(() =>
    assessmentSchema.parse({
      title: "Test",
      subject: "Math",
      assessment_type: "Test",
      earned_marks: 10,
      total_marks: 5,
    }),
  );
});
test("preserves incomplete source content and rejects duplicate question matching", () => {
  const q = {
    question_number: "1",
    question_text: "",
    student_answer: "unreadable",
    source_references: [],
    ambiguity: "Question obscured",
  };
  assert.equal(questionsSchema.parse([q])[0].ambiguity, "Question obscured");
  assert.throws(() => questionsSchema.parse([q, q]));
});
test("rejects oversized, empty, spoofed and unsupported upload types", () => {
  assert.throws(() => validateFile(Buffer.alloc(0), "image/png"));
  assert.throws(() =>
    validateFile(Buffer.alloc(MAX_FILE_BYTES + 1), "application/pdf"),
  );
  assert.throws(() => validateFile(Buffer.from("hello"), "image/png"));
  assert.throws(() => validateFile(Buffer.from("%PDF-1.7"), "image/png"));
  assert.equal(
    validateFile(Buffer.from("%PDF-1.7"), "application/pdf"),
    "application/pdf",
  );
});
test("rejects hallucinated document references and out-of-range pages", () => {
  const make = (page: number) =>
    questionsSchema.parse([
      {
        question_number: "1",
        question_text: "Derivative",
        student_answer: "2x",
        source_references: [{ document_id: id, page, quote: "2x" }],
      },
    ]);
  assert.doesNotThrow(() =>
    validateSourceReferences(make(2), [{ document_id: id, pages: 2 }]),
  );
  assert.throws(() =>
    validateSourceReferences(make(3), [{ document_id: id, pages: 2 }]),
  );
  assert.throws(() => validateSourceReferences(make(1), []));
});
