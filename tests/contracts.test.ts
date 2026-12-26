import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assessmentSchema,
  questionsSchema,
  validateAnalysis,
  validateSourceReferences,
} from "../shared/contracts";
import { compareReasoning, GeminiError } from "../server/provider";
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

test("comparison retries malformed provider feedback before returning validated results", async () => {
  let calls = 0;
  const result = await compareReasoning({
    async json(_instruction, _data, _files, schema) {
      assert.ok(schema);
      return ++calls === 1 ? { feedback: [{ confidence: 0.97 }] } : { feedback: [feedback] };
    },
  }, [question]);
  assert.equal(calls, 2);
  assert.deepEqual(result.feedback, [feedback]);
});

test("persistent malformed provider feedback becomes a Gemini error", async () => {
  let calls = 0;
  await assert.rejects(() => compareReasoning({
    async json() {
      calls++;
      return { feedback: [] };
    },
  }, [question]), GeminiError);
  assert.equal(calls, 2);
});

test("comparison clears model-generated deductions when no rubric was supplied", async () => {
  const result = await compareReasoning({
    async json() {
      return { feedback: [{ ...feedback, estimatedDeduction: 0 }] };
    },
  }, [question]);
  assert.equal(result.feedback[0].estimatedDeduction, null);
});

test("comparison splits a failed batch and merges validated feedback in question order", async () => {
  const questions = Array.from({ length: 5 }, (_, i) => ({
    ...question,
    id: "5f37cbf7-d026-4226-84b8-109db32c769" + i,
  }));
  const sizes: number[] = [];
  const result = await compareReasoning({
    async json(_instruction, input) {
      const { questions } = input as { questions: typeof question[] };
      sizes.push(questions.length);
      if (questions.length > 2) throw new GeminiError("Gateway failure", 502);
      return { feedback: questions.map(({ id }) => ({ ...feedback, questionId: id })) };
    },
  }, questions);
  assert.deepEqual(sizes.sort(), [1, 2, 2, 4]);
  assert.deepEqual(result.feedback.map(({ questionId }) => questionId), questions.map(({ id }) => id));
});

test("comparison does not split a batch when Gemini denies access", async () => {
  const questions = [question, { ...question, id: "69276343-dd46-490c-a3a4-ac78cd202c5a" }];
  let calls = 0;
  await assert.rejects(() => compareReasoning({
    async json() {
      calls++;
      throw new GeminiError("Key denied", 403);
    },
  }, questions), /Key denied/);
  assert.equal(calls, 1);
});

test("comparison recovers from invalid grouped identities with individual feedback", async () => {
  const questions = [
    { ...question, question_number: "8", ambiguity: "Illegible symbol" },
    { ...question, question_number: "9", id: "69276343-dd46-490c-a3a4-ac78cd202c5a" },
  ];
  const result = await compareReasoning({
    async json(_instruction, input) {
      const { questions } = input as { questions: typeof question[] };
      if (questions.length > 1) return { feedback: [feedback, feedback] };
      const { questionId: _id, ...individual } = feedback;
      return { feedback: [{ ...individual, confidence: "high", firstIncorrectStep: "" }] };
    },
  }, questions);
  assert.deepEqual(result.feedback.map(item => item.questionId), questions.map(q => q.id));
  assert.equal(result.feedback[0].confidence, "medium");
  assert.equal(result.feedback[0].firstIncorrectStep, null);
});

test("invalid individual feedback identifies the saved question", async () => {
  await assert.rejects(() => compareReasoning({
    async json() {
      return { feedback: [{ ...feedback, firstIncorrectStep: "Contradicts correct status" }] };
    },
  }, [{ ...question, question_number: "8" }]), /valid comparison feedback for question 8/);
});
