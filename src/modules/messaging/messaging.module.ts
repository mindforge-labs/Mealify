import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { AuthModule } from '../auth/auth.module';
import { CommerceModule } from '../commerce/commerce.module';
import { TelegramBotService } from './telegram-bot.service';

@Module({
  imports: [AuthModule, AgentModule, CommerceModule],
  providers: [TelegramBotService],
})
export class MessagingModule {}
