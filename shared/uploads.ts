import { z } from "zod";
export const uploadMetadataSchema = z.object({
  name: z.string().trim().min(1).max(200),
  mime: z.enum(["application/pdf", "image/png", "image/jpeg"]),
  size: z
    .number()
    .int()
    .positive()
    .max(10 * 1024 * 1024),
  document_type: z.enum(["student", "teacher", "rubric"]),
});
export function validateStoragePath(
  path: string,
  uid: string,
  assessmentId: string,
) {
  const parts = path.split("/");
  if (
    parts.length !== 3 ||
    parts[0] !== uid ||
    parts[1] !== assessmentId ||
    !z.string().uuid().safeParse(parts[2]).success
  ) {
    throw Object.assign(new Error("Invalid storage path"), { status: 400 });
  }
  return path;
}
