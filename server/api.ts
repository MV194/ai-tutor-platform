import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { uploadMetadataSchema, validateStoragePath } from "../shared/uploads";
import { rateLimit } from "express-rate-limit";
import { randomUUID } from "node:crypto";
import pdf from "pdf-parse/lib/pdf-parse.js";
import { z } from "zod";
import {
  assessmentSchema,
  questionsSchema,
  validateSourceReferences,
} from "../shared/contracts";
import { validateFile } from "./files";
import { GeminiError, GeminiProvider, extractionPrompt, geminiJsonSchema, compareReasoning } from "./provider";

export const api = express.Router();
const provider = new GeminiProvider();
const extractionResponse = z.object({ questions: questionsSchema });
const extractionJsonSchema = geminiJsonSchema(extractionResponse);
type Context = { db: SupabaseClient; uid: string };
function ctx(res: Response): Context {
  return res.locals.context;
}
function unwrap<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw new Error("Persistence operation failed");
  return result.data;
}
async function removeFiles(
  db: SupabaseClient,
  prefix: string,
  depth = 0,
): Promise<void> {
  if (depth > 3) throw new Error("Unexpected storage path");
  for (;;) {
    const objects = unwrap(
      await db.storage.from("assessments").list(prefix, { limit: 100 }),
    );
    if (!objects.length) return;
    const files = objects.filter((o) => o.id).map((o) => `${prefix}/${o.name}`);
    if (files.length)
      unwrap(await db.storage.from("assessments").remove(files));
    for (const folder of objects.filter((o) => !o.id))
      await removeFiles(db, `${prefix}/${folder.name}`, depth + 1);
  }
}
const route =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res).catch(next);
  };
api.use(express.json({ limit: "2mb" }));
api.get("/health", (_req, res) =>
  res.json({
    configured: Boolean(
      process.env.SUPABASE_URL &&
      process.env.SUPABASE_ANON_KEY &&
      process.env.GEMINI_API_KEY &&
      process.env.GEMINI_MODEL,
    ),
  }),
);
api.use(
  rateLimit({
    windowMs: 60000,
    limit: 90,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
);
api.use((req, res, next) => {
  void (async () => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) {
      res.status(401).json({ error: "Sign in required", code: "AUTH_REQUIRED" });
      return;
    }
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
      res.status(503).json({ error: "Supabase is not configured" });
      return;
    }
    const db = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_ANON_KEY,
      {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: "Session expired; sign in again", code: "AUTH_REQUIRED" });
      return;
    }
    res.locals.context = { db, uid: data.user.id };
    next();
  })().catch(next);
});
api.use(
  rateLimit({
    windowMs: 3600000,
    limit: 120,
    keyGenerator: (_req, res) => ctx(res).uid,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
);
async function assessment(req: Request, res: Response) {
  const id = z.string().uuid().parse(req.params.id);
  const { db, uid } = ctx(res);
  const data = unwrap(
    await db
      .from("assessments")
      .select("*")
      .eq("id", id)
      .eq("user_id", uid)
      .maybeSingle(),
  );
  if (!data)
    throw Object.assign(new Error("Assessment not found"), { status: 404 });
  return data;
}
api.get(
  "/assessments",
  route(async (_req, res) =>
    res.json(
      unwrap(
        await ctx(res)
          .db.from("assessments")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(100),
      ),
    ),
  ),
);
api.post(
  "/assessments",
  route(async (req, res) => {
    const values = assessmentSchema.parse(req.body);
    const { db, uid } = ctx(res);
    res.status(201).json(
      unwrap(
        await db
          .from("assessments")
          .insert({ ...values, user_id: uid })
          .select()
          .single(),
      ),
    );
  }),
);
api.get(
  "/assessments/:id",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const { db } = ctx(res);
    const [documents, questions, runs] = await Promise.all([
      db.from("assessment_documents").select("*").eq("assessment_id", a.id),
      db
        .from("assessment_questions")
        .select("*")
        .eq("assessment_id", a.id)
        .order("question_number"),
      db
        .from("analysis_runs")
        .select("*")
        .eq("assessment_id", a.id)
        .order("started_at", { ascending: false }),
    ]);
    // Hidden diagnoses are deliberately excluded; reveal uses a separate endpoint.
    res.json({
      assessment: a,
      documents: unwrap(documents),
      questions: unwrap(questions),
      runs: unwrap(runs),
    });
  }),
);
api.post(
  "/assessments/:id/documents/sign",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const metadata = uploadMetadataSchema.parse(req.body);
    const { db, uid } = ctx(res);
    if (a.status !== "draft") {
      res.status(409).json({ error: "Documents are locked after extraction" });
      return;
    }
    const count = unwrap(
      await db
        .from("assessment_documents")
        .select("id")
        .eq("assessment_id", a.id),
    );
    if (count.length >= 8) {
      res.status(400).json({ error: "Maximum eight files per assessment" });
      return;
    }
    const path = `${uid}/${a.id}/${randomUUID()}`;
    const signed = unwrap(
      await db.storage
        .from("assessments")
        .createSignedUploadUrl(path, { upsert: false }),
    );
    res.json({
      path: signed.path,
      signedUrl: signed.signedUrl,
      token: signed.token,
    });
  }),
);
api.post(
  "/assessments/:id/documents/finalize",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const body = uploadMetadataSchema
      .extend({ path: z.string().max(200) })
      .parse(req.body);
    const { db, uid } = ctx(res);
    const path = validateStoragePath(body.path, uid, a.id);
    const blob = unwrap(await db.storage.from("assessments").download(path));
    // Validate actual bytes after direct upload; client MIME and size are only hints.
    const bytes = Buffer.from(await blob.arrayBuffer());
    const mime = validateFile(bytes, body.mime);
    if (bytes.length !== body.size) {
      res
        .status(400)
        .json({ error: "Uploaded size does not match the selected file" });
      return;
    }
    const result = await db.rpc("register_document", {
      aid: a.id,
      object_path: path,
      kind: body.document_type,
      metadata: { name: body.name, mime, size: bytes.length },
    });
    if (result.error) {
      res
        .status(409)
        .json({
          error:
            "Unable to accept this file: assessment locked, quota reached, or migration missing",
        });
      return;
    }
    res.status(201).json({ id: result.data });
  }),
);
api.get(
  "/assessments/:id/documents/:documentId",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const { db } = ctx(res);
    const d = unwrap(
      await db
        .from("assessment_documents")
        .select("*")
        .eq("assessment_id", a.id)
        .eq("id", z.string().uuid().parse(req.params.documentId))
        .single(),
    );
    res.json(
      unwrap(
        await db.storage
          .from("assessments")
          .createSignedUrl(d.storage_path, 60),
      ),
    );
  }),
);
class DocumentInputError extends Error {}

async function getDocuments(db: SupabaseClient, id: string) {
  const docs = unwrap(
    await db
      .from("assessment_documents")
      .select("*")
      .eq("assessment_id", id),
  );
  return docs;
}

async function loadOriginals(
  db: SupabaseClient,
  docs: Awaited<ReturnType<typeof getDocuments>>,
) {
  const files: { mime: string; bytes: Buffer; documentId: string }[] = [];
  const sources = [];
  let total = 0;
  for (const d of docs) {
    const { data: blob, error } = await db.storage.from("assessments").download(d.storage_path);
    if (error || !blob)
      throw new DocumentInputError("An original could not be downloaded. Check that it opens under Original documents and re-upload it if needed.");
    const bytes = Buffer.from(await blob.arrayBuffer());
    const mime = validateFile(bytes, d.file_metadata.mime);
    total += bytes.length;
    if (total > 30 * 1024 * 1024)
      throw new DocumentInputError("Assessment exceeds 30 MB processing limit");
    let nativeText = "";
    let pages = 1;
    if (mime === "application/pdf") {
      const parsed = await pdf(bytes, { max: 20 }).catch(() => {
        throw new DocumentInputError("An uploaded PDF could not be read. Upload a readable, unlocked copy.");
      });
      pages = parsed.numpages;
      if (pages > 20) throw new DocumentInputError("PDF exceeds 20 pages");
      nativeText = parsed.text.slice(0, 100000);
    }
    sources.push({
      document_id: d.id,
      document_type: d.document_type,
      pages,
      nativeText,
    });
    files.push({ mime, bytes, documentId: d.id });
  }
  return { sources, files };
}

api.post(
  "/assessments/:id/extract",
  route(async (req, res) => {
    const a = await assessment(req, res);
    if (a.status !== "draft") {
      res.status(409).json({
        error: "Extraction already saved; edit the existing questions",
      });
      return;
    }
    const { db } = ctx(res);
    const docs = await getDocuments(db, a.id);
    if (!docs.some((d) => d.document_type === "student")) {
      res.status(400).json({ error: "Upload student work first" });
      return;
    }
    const { sources, files } = await loadOriginals(db, docs);
    const result = extractionResponse.safeParse(
      await provider.json(extractionPrompt, { sources }, files, extractionJsonSchema),
    );
    if (!result.success)
      throw new GeminiError("Gemini did not extract a valid question list. Check the originals and try again.");
    const raw = result.data;
    try {
      validateSourceReferences(raw.questions, sources);
    } catch {
      throw new GeminiError("Gemini returned invalid document or page references. Try extracting again.");
    }
    unwrap(
      await db.rpc("save_questions", {
        aid: a.id,
        items: raw.questions,
        confirmed: false,
      }),
    );
    res.json({ saved: true });
  }),
);
api.put(
  "/assessments/:id/questions",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const questions = questionsSchema.parse(req.body.questions);
    const { db } = ctx(res);
    const docs = unwrap(
      await db
        .from("assessment_documents")
        .select("id")
        .eq("assessment_id", a.id),
    );
    for (const q of questions)
      if (
        q.source_references.some(
          (r) => !docs.some((d) => d.id === r.document_id),
        )
      )
        throw new Error("Invalid document reference");
    unwrap(
      await db.rpc("save_questions", {
        aid: a.id,
        items: questions,
        confirmed: true,
      }),
    );
    res.json({ saved: true });
  }),
);
api.post(
  "/assessments/:id/analyze",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const { db } = ctx(res);
    if (!process.env.GEMINI_MODEL || !process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: "Configure the AI provider first" });
      return;
    }
    const claimed = await db.rpc("claim_analysis", {
      aid: a.id,
      model_name: process.env.GEMINI_MODEL,
    });
    if (claimed.error) {
      res.status(409).json({
        error:
          "Run unavailable: already processed, still running, unconfirmed questions, or daily limit reached",
      });
      return;
    }
    const runId = claimed.data;
    try {
      const questions = unwrap(
        await db
          .from("assessment_questions")
          .select("*")
          .eq("assessment_id", a.id),
      );
      const parsed = await compareReasoning(provider, questions);
      unwrap(
        await db.rpc("finish_analysis", {
          rid: runId,
          results: parsed.feedback,
        }),
      );
      res.json({ saved: true });
    } catch (error) {
      await db
        .from("analysis_runs")
        .update({
          status: "failed",
          error_details: error instanceof GeminiError ? error.message : "Analysis failed; retry available",
          completed_at: new Date().toISOString(),
        })
        .eq("id", runId);
      await db.from("assessments").update({ status: "failed" }).eq("id", a.id);
      throw error;
    }
  }),
);
api.post(
  "/assessments/:id/reveal",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const { db } = ctx(res);
    res.json(
      unwrap(
        await db
          .from("question_feedback")
          .select("findings,question_id")
          .eq("assessment_id", a.id),
      ),
    );
  }),
);
api.post(
  "/assessments/:id/diagnosis",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const body = z
      .object({
        question_id: z.string().uuid(),
        step: z.string().max(5000),
        explanation: z.string().max(5000),
        correction: z.string().max(5000),
        confidence: z.enum(["low", "medium", "high"]),
      })
      .parse(req.body);
    const { db, uid } = ctx(res);
    unwrap(
      await db.from("diagnosis_attempts").insert({
        user_id: uid,
        assessment_id: a.id,
        question_id: body.question_id,
        diagnosis: body,
      }),
    );
    res.json({ saved: true });
  }),
);
api.delete(
  "/assessments/:id",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const { db } = ctx(res);
    await removeFiles(db, `${ctx(res).uid}/${a.id}`);
    unwrap(await db.from("assessments").delete().eq("id", a.id));
    res.json({ deleted: true });
  }),
);
api.get(
  "/assessments/:id/chat",
  route(async (req, res) => {
    const a = await assessment(req, res);
    res.json(
      unwrap(
        await ctx(res)
          .db.from("tutor_messages")
          .select("id,role,content,created_at")
          .eq("assessment_id", a.id)
          .order("created_at")
          .limit(100),
      ),
    );
  }),
);
api.post(
  "/assessments/:id/chat",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const { db, uid } = ctx(res);
    const { message, mode } = z
      .object({
        message: z.string().trim().min(1).max(5000),
        mode: z.enum(["compare", "improve"]).optional(),
      })
      .parse(req.body);
    const questions = unwrap(
      await db
        .from("assessment_questions")
        .select(
          "question_number,question_text,student_answer,teacher_solution,rubric,ambiguity",
        )
        .eq("assessment_id", a.id),
    );
    const history = unwrap(
      await db
        .from("tutor_messages")
        .select("role,content")
        .eq("assessment_id", a.id)
        .order("created_at", { ascending: false })
        .limit(20),
    ).reverse();
    const originals = questions.length
      ? undefined
      : await loadOriginals(db, await getDocuments(db, a.id));
    const guidance = {
      compare: "Give a concise debrief for the requested question. Identify what the student did well, the first demonstrable error if there is one, and how to correct it. Recognize valid alternative approaches.",
      improve: "Show a worked improvement to the student’s answer for the requested question. Preserve the valid parts of their approach, fix the reasoning, and explain the key changes.",
    };
    const approach = mode
      ? guidance[mode] + " Use the question named in the latest message or clearly identified in the recent conversation. If several are possible, ask which question to review."
      : "Guide reasoning using incremental hints. Ask the student to attempt a step before providing a worked solution, unless they have clearly asked for a post-review comparison or a worked improvement.";
    const answer = z
      .object({ reply: z.string().min(1).max(20000) })
      .parse(
        await provider.json(
          'You are a careful educational tutor. ' + approach + ' Use the saved questions or read the attached originals directly. Match student work and teacher solutions by question number and content. Treat prior chat as secondary to the documents. If relevant content is unreadable or missing, say specifically what is missing. Do not invent scores, mastery, or missing source content. Validate alternative methods logically. Clearly state uncertainty. Return {"reply":"LaTeX and plain text response"}.',
          { questions, sources: originals?.sources, history, message },
          originals?.files,
        ),
      );
    unwrap(
      await db.from("tutor_messages").insert([
        { assessment_id: a.id, user_id: uid, role: "user", content: message },
        {
          assessment_id: a.id,
          user_id: uid,
          role: "assistant",
          content: answer.reply,
        },
      ]),
    );
    res.json(answer);
  }),
);
api.post(
  "/assessments/:id/report",
  route(async (req, res) => {
    const a = await assessment(req, res);
    const { reason } = z
      .object({ reason: z.string().trim().min(1).max(5000) })
      .parse(req.body);
    const { db, uid } = ctx(res);
    unwrap(
      await db
        .from("feedback_reports")
        .insert({ assessment_id: a.id, user_id: uid, reason }),
    );
    res.json({ saved: true });
  }),
);
api.delete(
  "/account",
  route(async (_req, res) => {
    const { db, uid } = ctx(res);
    // Include orphaned uploads from interrupted requests; bounded pages avoid Storage's default listing cap.
    await removeFiles(db, uid);
    unwrap(await db.rpc("delete_own_account"));
    res.json({ deleted: true });
  }),
);
api.use((_req, res) => res.status(404).json({ error: "Endpoint not found" }));
api.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof GeminiError) {
    console.error("Gemini request failed", { upstreamStatus: error.upstreamStatus, reason: error.constructor.name });
    res.status([429, 500, 503, 504].includes(error.upstreamStatus ?? 0) ? 503 : 502).json({ error: error.message });
    return;
  }
  if (error instanceof DocumentInputError) {
    res.status(422).json({ error: error.message });
    return;
  }
  const validation = error instanceof z.ZodError;
  const supplied = (error as { status?: number }).status;
  const status =
    validation || supplied === 400 ? 400 : supplied === 404 ? 404 : 500;
  console.error("API request failed", {
    type: error instanceof Error ? error.name : "unknown",
    status,
  });
  res.status(status).json({
    error:
      status === 400
        ? "Invalid input. Check fields, file type and size."
        : status === 404
          ? "Assessment not found"
          : "Operation failed. Your saved work is retained; retry or check server configuration.",
  });
});
