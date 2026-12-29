import { Transform } from "node:stream";
export class UploadValidationError extends Error {}
function headerMatches(mime: string, bytes: Buffer) {
  switch (mime) {
    case "image/jpeg":
      return bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    case "image/png":
      return bytes
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case "image/gif":
      return ["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString());
    case "image/webp":
      return (
        bytes.subarray(0, 4).toString() === "RIFF" &&
        bytes.subarray(8, 12).toString() === "WEBP"
      );
    case "application/pdf":
      return bytes.subarray(0, 5).toString() === "%PDF-";
    case "text/plain":
      return !bytes.includes(0);
    default:
      return false;
  }
}
/** Verifica extensión y cabecera; limita bytes aunque el cliente falsee Content-Length. */
export function validateStream(mime: string, expected: number, max: number) {
  let bytes = 0;
  let prefix = Buffer.alloc(0);
  let accepted = false;
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bytes += chunk.length;
      if (bytes > expected || bytes > max) {
        cb(new UploadValidationError("Archivo demasiado grande"));
        return;
      }
      if (!accepted) {
        prefix = Buffer.concat([prefix, chunk]);
        if (prefix.length < Math.min(16, expected)) {
          cb();
          return;
        }
        if (!headerMatches(mime, prefix.subarray(0, 16))) {
          cb(new UploadValidationError("Contenido de archivo incompatible"));
          return;
        }
        accepted = true;
        this.push(prefix);
        prefix = Buffer.alloc(0);
        cb();
        return;
      }
      cb(null, chunk);
    },
    flush(cb) {
      if (bytes !== expected || !accepted) {
        cb(new UploadValidationError("Tamaño de archivo no coincide"));
        return;
      }
      cb();
    },
  });
}
