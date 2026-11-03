export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export function validateFile(buffer: Buffer, mime: string) {
  if (!buffer.length || buffer.length > MAX_FILE_BYTES)
    throw Object.assign(new Error("Files must be between 1 byte and 10 MB"), {
      status: 400,
    });
  const detected =
    buffer.subarray(0, 5).toString() === "%PDF-"
      ? "application/pdf"
      : buffer
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        ? "image/png"
        : buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255
          ? "image/jpeg"
          : null;
  if (!detected || detected !== mime)
    throw Object.assign(
      new Error("Only PDF, PNG and JPEG file signatures are supported"),
      { status: 400 },
    );
  return detected;
}
