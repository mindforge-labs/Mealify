import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BhxAuthService } from '../auth/bhx-auth.service';

const TELEGRAM_API_BASE_URL = 'https://api.telegram.org';
const LONG_POLL_SECONDS = 20;

@Injectable()
export class TelegramBotService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelegramBotService.name);
  private token: string | undefined;
  private running = false;
  private nextUpdateId = 0;
  private pollingController: AbortController | undefined;
  private pollingTask: Promise<void> | undefined;

  constructor(
    private readonly config: ConfigService,
    private readonly auth: BhxAuthService,
  ) {}

  onModuleInit(): void {
    this.token = this.config.get<string>('TELEGRAM_BOT_TOKEN')?.trim();
    if (!this.token) {
      this.logger.warn(
        'Telegram bot is disabled; set TELEGRAM_BOT_TOKEN to enable polling',
      );
      return;
    }
    this.running = true;
    this.pollingTask = this.pollUpdates();
  }

  async onModuleDestroy(): Promise<void> {
    this.running = false;
    this.pollingController?.abort();
    await this.pollingTask;
  }

  private async pollUpdates(): Promise<void> {
    let retryDelayMs = 1000;
    while (this.running) {
      try {
        const updates = await this.getUpdates();
        retryDelayMs = 1000;
        for (const update of updates) {
          if (typeof update['update_id'] === 'number') {
            this.nextUpdateId = update['update_id'] + 1;
          }
          await this.handleUpdate(update);
        }
      } catch {
        if (!this.running) {
          break;
        }
        this.logger.error('Telegram polling failed; retrying shortly');
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        retryDelayMs = Math.min(retryDelayMs * 2, 30000);
      }
    }
  }

  private async getUpdates(): Promise<Record<string, unknown>[]> {
    const controller = new AbortController();
    this.pollingController = controller;
    const result = await this.telegramRequest(
      'getUpdates',
      {
        offset: this.nextUpdateId,
        timeout: LONG_POLL_SECONDS,
        allowed_updates: ['message'],
      },
      controller.signal,
    );
    if (!Array.isArray(result)) {
      throw new Error('Telegram returned an invalid updates response');
    }
    return result.filter(this.isRecord);
  }

  private async handleUpdate(update: Record<string, unknown>): Promise<void> {
    const message = update['message'];
    if (!this.isRecord(message)) {
      return;
    }
    const chat = message['chat'];
    const from = message['from'];
    if (
      !this.isRecord(chat) ||
      chat['type'] !== 'private' ||
      !this.isRecord(from) ||
      typeof from['id'] !== 'number' ||
      !Number.isSafeInteger(from['id']) ||
      typeof chat['id'] !== 'number' ||
      !Number.isSafeInteger(chat['id']) ||
      typeof message['text'] !== 'string'
    ) {
      return;
    }

    try {
      const response = await this.handleCommand(
        String(from['id']),
        message['text'],
      );
      if (response) {
        await this.sendMessage(chat['id'], response);
      }
    } catch (error) {
      this.logger.error(
        `Telegram command failed (${error instanceof Error ? error.constructor.name : 'unknown error'})`,
      );
      await this.sendMessage(chat['id'], this.userFacingError(error));
    }
  }

  private async handleCommand(
    telegramUserId: string,
    text: string,
  ): Promise<string> {
    const [rawCommand, ...args] = text.trim().split(/\s+/);
    const command = rawCommand?.split('@', 1)[0].toLowerCase();

    if (command === '/start' || command === '/help') {
      return [
        'BHX meal-planning agent đã sẵn sàng.',
        '',
        'Đăng nhập BHX:',
        '/login <số_điện_thoại>',
        '/verify <mã_OTP>',
        '/cancel',
        '/status',
      ].join('\n');
    }

    if (command === '/login') {
      if (args.length !== 1) {
        throw new BadRequestException('Dùng: /login <số_điện_thoại>');
      }
      const result = await this.auth.requestOtp(
        telegramUserId,
        args[0],
      );
      return `BHX đã nhận yêu cầu OTP. Mã hết hạn lúc ${result.expiresAt}.\nSau khi nhận mã, gửi /verify <mã_OTP>.`;
    }

    if (command === '/verify') {
      if (args.length !== 1) {
        throw new BadRequestException('Dùng: /verify <mã_OTP>');
      }
      const result = await this.auth.verifyOtp(
        telegramUserId,
        args[0],
      );
      return `Đã liên kết tài khoản BHX ${result.phoneNumber} thành công.`;
    }

    if (command === '/cancel') {
      await this.auth.cancelPendingLogin(telegramUserId);
      return 'Đã hủy phiên đăng nhập BHX đang chờ.';
    }

    if (command === '/status') {
      const context = await this.auth.getAuthenticatedContext(telegramUserId);
      return `Tài khoản BHX đã liên kết (${context.customerId}).`;
    }

    return 'Chưa hỗ trợ câu lệnh này. Gửi /help để xem hướng dẫn.';
  }

  private async sendMessage(chatId: number, text: string): Promise<void> {
    await this.telegramRequest('sendMessage', {
      chat_id: chatId,
      text,
    });
  }

  private async telegramRequest(
    method: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (!this.token) {
      throw new Error('Telegram bot token is not configured');
    }
    let response: Response;
    try {
      response = await fetch(
        `${TELEGRAM_API_BASE_URL}/bot${this.token}/${method}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        },
      );
    } catch {
      throw new Error('Telegram Bot API is unreachable');
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new Error('Telegram Bot API returned invalid JSON');
    }
    if (
      !response.ok ||
      !this.isRecord(payload) ||
      payload['ok'] !== true
    ) {
      throw new Error('Telegram Bot API rejected the request');
    }
    return payload['result'];
  }

  private userFacingError(error: unknown): string {
    if (error instanceof HttpException) {
      const response = error.getResponse();
      if (typeof response === 'string') {
        return response;
      }
      if (this.isRecord(response)) {
        const message = response['message'];
        if (typeof message === 'string') {
          return message;
        }
        if (
          Array.isArray(message) &&
          message.every((item) => typeof item === 'string')
        ) {
          return message.join('\n');
        }
      }
    }
    return 'Có lỗi khi xử lý yêu cầu. Vui lòng thử lại sau.';
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
