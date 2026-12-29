import {
  Controller,
  Get,
  Post,
  Req,
  Param,
  Query,
  BadRequestException,
  Header,
} from "@nestjs/common";
import type { Request } from "express";
import { auth, parse } from "../../common/security";
import { id, upload } from "@kb/validations";
import { store, download } from "./service";
@Controller("attachments")
export class AttachmentsController {
  @Post("upload") async upload(
    @Req() req: Request,
    @Query() q: Record<string, unknown>,
  ) {
    const a = await auth(req);
    if (!req.is("application/octet-stream"))
      throw new BadRequestException("Formato de subida inválido");
    const p = parse(upload, { ...q, size: Number(q.size) });
    const declared = req.get("content-length");
    if (declared && Number(declared) !== p.size)
      throw new BadRequestException("Tamaño de archivo no coincide");
    return store(a, p, req);
  }
  @Get(":id/download")
  @Header("Cache-Control", "private, no-store")
  async download(@Req() req: Request, @Param("id") v: string) {
    return download(await auth(req), parse(id, v));
  }
}
