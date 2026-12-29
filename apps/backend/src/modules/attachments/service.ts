import mongoose from "mongoose";
import type { Readable } from "node:stream";
import {
  validateStream,
  UploadValidationError,
} from "../../common/file-validation";
import { pipeline } from "node:stream/promises";
import {
  ServiceUnavailableException,
  BadRequestException,
  NotFoundException,
  StreamableFile,
} from "@nestjs/common";
import { env } from "../../infrastructure/config";
import { Attachment, oid } from "../../infrastructure/models";
import { Actor, limit } from "../../common/security";
import { getConversation, scope } from "../conversations/service";
const extensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
  "text/plain": "txt",
};
let activeUploads = 0;
const maxConcurrentUploads = 8;
function bucket() {
  const db = mongoose.connection.db;
  if (!db)
    throw new ServiceUnavailableException("Almacenamiento no disponible");
  return new mongoose.mongo.GridFSBucket(db, { bucketName: "kb_files" });
}
export async function store(
  a: Actor,
  p: {
    conversationId: string;
    filename: string;
    mimeType: string;
    size: number;
  },
  source: Readable,
) {
  await limit("files:" + a.tenantId + ":" + a.subjectId, 20, 60);
  if (p.size > env.maxUploadBytes)
    throw new BadRequestException("Archivo demasiado grande");
  const c = await getConversation(a, p.conversationId);
  if (c.status === "closed")
    throw new BadRequestException("La conversación está cerrada");
  const ext = extensions[p.mimeType];
  if (!ext) throw new BadRequestException("Formato no permitido");
  const accepted = p.mimeType === "image/jpeg" ? ["jpg", "jpeg"] : [ext];
  if (!accepted.includes(p.filename.split(".").at(-1)?.toLowerCase() || ""))
    throw new BadRequestException("Extensión incompatible");
  const filename = p.filename.replace(/[\\/\x00-\x1f\x7f]/g, "_");
  if (activeUploads >= maxConcurrentUploads)
    throw new ServiceUnavailableException(
      "Demasiadas subidas simultáneas; reintentá en unos segundos",
    );
  activeUploads++;
  const storageId = new mongoose.Types.ObjectId();
  let rowId: string | undefined;
  let storage: ReturnType<typeof bucket> | undefined;
  let stream:
    ReturnType<ReturnType<typeof bucket>["openUploadStreamWithId"]> | undefined;
  try {
    storage = bucket();
    const row = await Attachment.create({
      ...scope(a),
      conversationId: oid(p.conversationId),
      uploaderId: oid(a.subjectId),
      filename,
      mimeType: p.mimeType,
      size: p.size,
      storageKey: String(storageId),
      state: "pending",
    });
    rowId = String(row._id);
    stream = storage.openUploadStreamWithId(storageId, filename, {
      metadata: {
        tenantId: a.tenantId,
        conversationId: p.conversationId,
        attachmentId: rowId,
        mimeType: p.mimeType,
      },
    });
    await pipeline(
      source,
      validateStream(p.mimeType, p.size, env.maxUploadBytes),
      stream,
    );
    await Attachment.updateOne(
      { ...scope(a), _id: row._id, state: "pending" },
      { $set: { state: "ready" } },
    );
    return { id: rowId };
  } catch (error) {
    if (stream) await stream.abort().catch(() => {});
    if (storage) await storage.delete(storageId).catch(() => {});
    if (rowId)
      await Attachment.deleteOne({ ...scope(a), _id: oid(rowId) }).catch(
        () => {},
      );
    if (error instanceof UploadValidationError)
      throw new BadRequestException(error.message);
    throw error;
  } finally {
    activeUploads--;
  }
}
export async function download(a: Actor, id: string) {
  const row = await Attachment.findOne({
    ...scope(a),
    _id: oid(id),
    state: "ready",
    messageId: { $exists: true },
  }).lean();
  if (!row) throw new NotFoundException();
  await getConversation(a, String(row.conversationId));
  const storage = bucket();
  if (!/^[a-f0-9]{24}$/i.test(row.storageKey))
    throw new NotFoundException("Archivo no encontrado");
  const storageId = oid(row.storageKey);
  const file = await storage
    .find({
      _id: storageId,
      "metadata.tenantId": a.tenantId,
      "metadata.conversationId": String(row.conversationId),
      "metadata.attachmentId": String(row._id),
    })
    .next();
  if (!file || file.length !== row.size)
    throw new NotFoundException("Archivo no encontrado");
  const disposition =
    "attachment; filename*=UTF-8''" +
    encodeURIComponent(row.filename || "archivo");
  return new StreamableFile(storage.openDownloadStream(storageId), {
    type: "application/octet-stream",
    disposition,
    length: file.length,
  });
}
