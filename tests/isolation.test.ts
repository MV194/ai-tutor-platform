import "dotenv/config";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
const ready = Boolean(
  process.env.TEST_USER_A_EMAIL &&
  process.env.TEST_USER_A_PASSWORD &&
  process.env.TEST_USER_B_EMAIL &&
  process.env.TEST_USER_B_PASSWORD &&
  process.env.SUPABASE_URL &&
  process.env.SUPABASE_ANON_KEY,
);
test(
  "real Supabase RLS isolates two users and enforces parent ownership",
  { skip: !ready },
  async () => {
    const clients = ["A", "B"].map(() =>
      createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
        auth: { persistSession: false },
      }),
    );
    const [a, b] = clients;
    try {
      for (let i = 0; i < 2; i++) {
        const suffix = i ? "B" : "A";
        const r = await clients[i].auth.signInWithPassword({
          email: process.env[`TEST_USER_${suffix}_EMAIL`]!,
          password: process.env[`TEST_USER_${suffix}_PASSWORD`]!,
        });
        assert.ifError(r.error);
      }
      const uid = (await a.auth.getUser()).data.user!.id;
      const other = (await b.auth.getUser()).data.user!.id;
      const made = await a
        .from("assessments")
        .insert({
          user_id: uid,
          title: "Isolation fixture",
          subject: "Math",
          assessment_type: "Test",
        })
        .select()
        .single();
      assert.ifError(made.error);
      try {
        const read = await b
          .from("assessments")
          .select("*")
          .eq("id", made.data.id);
        assert.ifError(read.error);
        assert.deepEqual(read.data, []);
        const spoof = await b
          .from("assessments")
          .insert({
            user_id: uid,
            title: "Spoof",
            subject: "Math",
            assessment_type: "Test",
          });
        assert.ok(spoof.error);
        const child = await b
          .from("assessment_documents")
          .insert({
            assessment_id: made.data.id,
            user_id: other,
            document_type: "student",
            storage_path: `${other}/bad`,
            file_metadata: {},
          });
        assert.ok(child.error);
        const claim = await b.rpc("claim_analysis", {
          aid: made.data.id,
          model_name: "test",
        });
        assert.ok(claim.error);
        const file = await a.storage
          .from("assessments")
          .upload(`${uid}/${made.data.id}/test.pdf`, Buffer.from("%PDF-1.7"), {
            contentType: "application/pdf",
          });
        assert.ifError(file.error);
        try {
          const foreign = await b.storage
            .from("assessments")
            .download(file.data!.path);
          assert.ok(foreign.error);
        } finally {
          await a.storage.from("assessments").remove([file.data!.path]);
        }
      } finally {
        await a.from("assessments").delete().eq("id", made.data.id);
      }
    } finally {
      await Promise.all(clients.map((c) => c.auth.signOut()));
    }
  },
);
