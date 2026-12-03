import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './database/prisma.module';
import { AgentModule } from './modules/agent/agent.module';
import { AuthModule } from './modules/auth/auth.module';
import { BhxModule } from './modules/bhx/bhx.module';
import { CommerceModule } from './modules/commerce/commerce.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { AppController } from './app.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    AgentModule,
    CommerceModule,
    BhxModule,
    MessagingModule,
  ],
  controllers: [AppController],
})
export class AppModule { }
