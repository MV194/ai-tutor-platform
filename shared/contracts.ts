import { z } from "zod";

export const categories = [
  "conceptual",
  "arithmetic",
  "algebra",
  "formula",
  "justification",
  "misreading",
  "incomplete",
  "notation",
  "method_application",
  "other",
] as const;
const text = z.string().max(20000);
export const assessmentSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    subject: z.string().trim().min(1).max(100),
    course: z.string().max(200).default(""),
    assessment_type: z.enum(["Quiz", "Test", "Exam", "Assignment", "Other"]),
    assessment_date: z.string().date().nullable().default(null),
    earned_marks: z.number().nonnegative().nullable().default(null),
    total_marks: z.number().positive().nullable().default(null),
  })
  .refine(
    (v) =>
      v.earned_marks === null ||
      v.total_marks === null ||
      v.earned_marks <= v.total_marks,
    "Earned marks exceed total marks",
  );
export const questionSchema = z
  .object({
    question_number: z.string().min(1).max(40),
    question_text: text,
    student_answer: text,
    teacher_solution: text.default(""),
    rubric: text.default(""),
    source_references: z
      .array(
        z.object({
          document_id: z.string().uuid(),
          page: z.number().int().min(1),
          quote: z.string().max(2000),
        }),
      )
      .max(50),
    ambiguity: z.string().max(3000).default(""),
    maximum_marks: z.number().nonnegative().nullable().default(null),
    awarded_marks: z.number().nonnegative().nullable().default(null),
  })
  .refine(
    (q) =>
      q.maximum_marks === null ||
      q.awarded_marks === null ||
      q.awarded_marks <= q.maximum_marks,
    "Awarded marks exceed maximum",
  );
export const questionsSchema = z
  .array(questionSchema)
  .min(1)
  .max(50)
  .refine(
    (q) => new Set(q.map((v) => v.question_number)).size === q.length,
    "Question numbers must be unique",
  );
export const feedbackSchema = z.object({
  questionId: z.string().uuid(),
  correctnessStatus: z.enum([
    "correct",
    "partially_correct",
    "incorrect",
    "uncertain",
  ]),
  confidence: z.enum(["low", "medium", "high"]),
  studentApproachSummary: text,
  correctElements: z.array(text).max(20),
  firstIncorrectStep: text.nullable(),
  errorFindings: z
    .array(
      z.object({
        errorType: z.enum(categories),
        studentStep: text,
        explanation: text,
        correctedStep: text,
        supportingEvidence: text,
        confidence: z.enum(["low", "medium", "high"]),
      }),
    )
    .max(20),
  missingSteps: z.array(text).max(20),
  correctedSolution: text,
  rubricAlignment: text,
  gradingUncertainty: text,
  estimatedDeduction: z.number().nonnegative().nullable(),
  conceptTags: z.array(z.string().min(1).max(100)).max(10),
  recommendedPractice: z.array(text).max(5),
});
export const analysisSchema = z.object({
  feedback: z.array(feedbackSchema).min(1).max(50),
});
export function validateAnalysis(
  value: unknown,
  questions: {
    id: string;
    rubric: string;
    ambiguity: string;
    maximum_marks: number | null;
  }[],
) {
  const parsed = analysisSchema.parse(value);
  if (
    parsed.feedback.length !== questions.length ||
    new Set(parsed.feedback.map((f) => f.questionId)).size !== questions.length
  )
    throw new Error("Incomplete or duplicate feedback");
  for (const f of parsed.feedback) {
    const q = questions.find((q) => q.id === f.questionId);
    if (!q) throw new Error("Unknown question");
    if (
      f.estimatedDeduction !== null &&
      (!q.rubric.trim() ||
        (q.maximum_marks !== null && f.estimatedDeduction > q.maximum_marks))
    )
      throw new Error("Unsupported grading estimate");
    if (q.ambiguity.trim() && f.confidence === "high")
      throw new Error("Ambiguous source cannot have high confidence");
    if (
      f.correctnessStatus === "correct" &&
      (f.firstIncorrectStep !== null || f.errorFindings.length)
    )
      throw new Error("Contradictory correctness");
  }
  return parsed;
}
export type Feedback = z.infer<typeof feedbackSchema>;
export function validateSourceReferences(
  questions: z.infer<typeof questionsSchema>,
  sources: { document_id: string; pages: number }[],
) {
  for (const q of questions)
    for (const ref of q.source_references) {
      const source = sources.find((s) => s.document_id === ref.document_id);
      if (!source || ref.page > source.pages)
        throw new Error("Invalid source reference");
    }
}
