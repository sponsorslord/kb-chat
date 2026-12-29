import {
  Module,
  Controller,
  Get,
  ServiceUnavailableException,
} from "@nestjs/common";
import mongoose from "mongoose";
import { AuthController } from "./modules/auth/controller";
import { TenantsController } from "./modules/tenants/controller";
import { ConversationsController } from "./modules/conversations/controller";
import { UsersController } from "./modules/users/controller";
import { AttachmentsController } from "./modules/attachments/controller";
import { NotificationsController } from "./modules/notifications/controller";
import { RealtimeGateway } from "./modules/realtime/gateway";
@Controller("health")
class Health {
  @Get() async check() {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db)
      throw new ServiceUnavailableException();
    try {
      await mongoose.connection.db.command({ ping: 1 });
    } catch {
      throw new ServiceUnavailableException();
    }
    return { status: "ok" };
  }
}
@Module({
  controllers: [
    Health,
    AuthController,
    TenantsController,
    ConversationsController,
    UsersController,
    AttachmentsController,
    NotificationsController,
  ],
  providers: [RealtimeGateway],
})
export class AppModule {}
