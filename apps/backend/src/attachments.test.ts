import { describe, expect, it } from "vitest";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { validateStream } from "./common/file-validation";
async function run(mime: string, chunks: Buffer[], size: number, max = 1024) {
  const output: Buffer[] = [];
  await pipeline(
    Readable.from(chunks),
    validateStream(mime, size, max),
    new Writable({
      write(chunk, _enc, callback) {
        output.push(Buffer.from(chunk));
        callback();
      },
    }),
  );
  return Buffer.concat(output);
}
describe("validación de la subida GridFS", () => {
  it("transmite el archivo válido sin alterarlo", async () => {
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 2, 4, 5, 6]);
    expect(
      await run("image/png", [png.subarray(0, 4), png.subarray(4)], png.length),
    ).toEqual(png);
  });
  it("rechaza cabeceras falsas y tamaños declarados incorrectos", async () => {
    await expect(run("image/png", [Buffer.from("not PNG")], 7)).rejects.toThrow(
      "Contenido",
    );
    await expect(run("text/plain", [Buffer.from("test")], 3)).rejects.toThrow(
      "grande",
    );
    await expect(run("text/plain", [Buffer.from("test")], 10)).rejects.toThrow(
      "Tamaño",
    );
  });
  it("limita tamaño real incluso si el valor declarado es mayor", async () => {
    await expect(
      run("text/plain", [Buffer.from("abcdef")], 6, 4),
    ).rejects.toThrow("grande");
  });
});
