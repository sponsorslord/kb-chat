import { Controller, Get, Patch, Body, Req, Param, BadRequestException } from "@nestjs/common";
import type { Request } from "express";
import { Tenant, AdminAudit, oid } from "../../infrastructure/models";
import { auth, staff, parse, resolveTenant } from "../../common/security";
import { landing, landingErrorMessage, slug } from "@kb/validations";
@Controller("tenants")
export class TenantsController {
  @Get("public/:slug") async publicTenant(
    @Param("slug") s: string,
    @Req() req: Request,
  ) {
    const t = await resolveTenant(parse(slug, s), req.get("origin"));
    const {
      _id,
      name,
      slug: tenantSlug,
      logo,
      primaryColor,
      secondaryColor,
      landingConfig,
      chatConfig,
    } = t;
    return {
      _id,
      name,
      slug: tenantSlug,
      logo,
      primaryColor,
      secondaryColor,
      landingConfig,
      chatConfig,
    };
  }
  @Patch("settings") async settings(@Req() req: Request, @Body() raw: unknown) {
    const a = staff(await auth(req), true);
    const result = landing.safeParse(raw);
    if (!result.success) throw new BadRequestException(landingErrorMessage(result.error));
    const updated = await Tenant.findOneAndUpdate(
      { _id: oid(a.tenantId) },
      { $set: result.data },
      { new: true },
    )
      .select(
        "name slug logo primaryColor secondaryColor landingConfig chatConfig settings",
      )
      .lean();
    await AdminAudit.create({
      tenantId: oid(a.tenantId),
      actorId: oid(a.subjectId),
      resourceId: oid(a.tenantId),
      type: "tenant.settings.updated",
    });
    return updated;
  }
}
