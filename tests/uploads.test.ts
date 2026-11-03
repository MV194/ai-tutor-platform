import { test } from "node:test";
import assert from "node:assert/strict";
import { uploadMetadataSchema, validateStoragePath } from "../shared/uploads";
const uid = "5f37cbf7-d026-4226-84b8-109db32c769f",
  aid = "69276343-dd46-490c-a3a4-ac78cd202c5a",
  file = "1a53c8bb-33f9-40a6-b6f4-18bb3f82ee96";
test("direct upload permits 10 MB files without sending bytes to the API", () => {
  const metadata = {
    name: "work.pdf",
    mime: "application/pdf",
    size: 10 * 1024 * 1024,
    document_type: "student",
  };
  assert.equal(uploadMetadataSchema.parse(metadata).size, metadata.size);
  assert.throws(() =>
    uploadMetadataSchema.parse({ ...metadata, size: metadata.size + 1 }),
  );
  assert.throws(() =>
    uploadMetadataSchema.parse({ ...metadata, mime: "text/html" }),
  );
  assert.throws(() =>
    uploadMetadataSchema.parse({ ...metadata, document_type: "administrator" }),
  );
});
test("finalization requires the exact authenticated owner and assessment prefix", () => {
  assert.equal(
    validateStoragePath(`${uid}/${aid}/${file}`, uid, aid),
    `${uid}/${aid}/${file}`,
  );
  for (const path of [
    `${aid}/${aid}/${file}`,
    `${uid}/${uid}/${file}`,
    `${uid}/${aid}/../${file}`,
    `${uid}/${aid}/not-a-uuid`,
  ])
    assert.throws(() => validateStoragePath(path, uid, aid));
});
