import { readFileSync } from "node:fs";
import { join } from "node:path";

export function profileFixture(paddingBytes = 0) {
  const original = readFileSync(join(__dirname, "profile.jpg"));
  const parts = [original.subarray(0, 2)];
  // Add legitimate JPEG comment segments to exercise the request byte limit.
  while (paddingBytes > 0) {
    const size = Math.min(paddingBytes, 60000);
    const segment = Buffer.alloc(size + 4);
    segment[0] = 0xff;
    segment[1] = 0xfe;
    segment.writeUInt16BE(size + 2, 2);
    parts.push(segment);
    paddingBytes -= size;
  }
  parts.push(original.subarray(2));
  return Buffer.concat(parts);
}
export const jpegDataUrl = (buffer: Buffer) => `data:image/jpeg;base64,${buffer.toString("base64")}`;
