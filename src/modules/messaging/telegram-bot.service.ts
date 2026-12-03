import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MealPlanningService } from '../agent/meal-planning.service';
import { MealSlot } from '../agent/meal-plan.contract';
import { BhxAuthService } from '../auth/bhx-auth.service';
import { CommerceWorkflowService } from '../commerce/commerce-workflow.service';

const TELEGRAM_API_BASE_URL = 'https://api.telegram.org';
const LONG_POLL_SECONDS = 20;
const DEFAULT_MEAL_SERVINGS = 4;
const VIETNAMESE_NUMBER_WORDS: Record<string, number> = {
  một: 1,
  hai: 2,
  ba: 3,
  bốn: 4,
  tư: 4,
  năm: 5,
  sáu: 6,
  bảy: 7,
  tám: 8,
  chín: 9,
  mười: 10,
};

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
    private readonly mealPlanning: MealPlanningService,
    private readonly commerce: CommerceWorkflowService,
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
        await this.sendMessage(
          chat['id'],
          response,
          response.includes('Ảnh tham khảo (nguồn web): https://'),
        );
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
        'Gợi ý món ăn:',
        '/meal <yêu cầu>',
        '',
        'Đăng nhập BHX:',
        '/login <số_điện_thoại>',
        '/verify <mã_OTP>',
        '/cancel',
        '/status',
        '/profile',
        '/location <address_id> <old_store_id>',
        '/search <từ khóa>',
        '/add <product_id> [số lượng]',
      ].join('\n');
    }

    if (command === '/meal') {
      const requestText = args.join(' ').trim();
      if (!requestText) {
        throw new BadRequestException(
          'Dùng: /meal <yêu cầu gợi ý món ăn>',
        );
      }

      const { servings, assumed } = this.extractServings(requestText);
      const result = await this.mealPlanning.suggestMeals(telegramUserId, {
        requestText,
        servings,
        mealSlots: [MealSlot.DINNER],
      });

      return [
        ...(assumed
          ? [
              'Mình chưa thấy số người, nên sẽ giả sử gia đình bạn có 4 người nhé.',
              '',
            ]
          : []),
        `Gợi ý bữa tối cho ${result.servings} người:`,
        ...result.suggestions.map(
          (suggestion, index) =>
            `${index + 1}. ${suggestion.dishName} (${suggestion.optionId})\n` +
            `${suggestion.description}\n` +
            `Ảnh tham khảo (nguồn web): ${suggestion.imageSourceUrl ?? 'chưa tìm được nguồn phù hợp'}\n` +
            `Nguyên liệu: ${suggestion.ingredients
              .map(
                (ingredient) =>
                  `${ingredient.name} ${ingredient.quantity} ${ingredient.unit}`,
              )
              .join(', ')}`,
        ),
      ].join('\n\n');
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
      await this.commerce.resetForNewBhxSession(telegramUserId);
      return [
        `Đã liên kết tài khoản BHX ${result.phoneNumber} thành công.`,
        'BHX đã tạo cart mới khi đăng nhập OTP; các sản phẩm chưa checkout từ cart cũ không còn.',
      ].join('\n');
    }

    if (command === '/cancel') {
      await this.auth.cancelPendingLogin(telegramUserId);
      return 'Đã hủy phiên đăng nhập BHX đang chờ.';
    }

    if (command === '/status') {
      const context = await this.auth.getAuthenticatedContext(telegramUserId);
      return `Tài khoản BHX đã liên kết (${context.customerId}).`;
    }

    if (command === '/profile') {
      const profile = await this.commerce.getProfile(telegramUserId);
      const addresses = profile.addressReceiver;
      return [
        'Hồ sơ BHX:',
        `Họ tên: ${profile.fullName}`,
        `Số điện thoại: ${profile.phoneNumber}`,
        'Địa chỉ nhận hàng:',
        ...(addresses.length === 0
          ? ['Chưa có địa chỉ đã lưu.']
          : addresses.slice(0, 10).map((address, index) =>
              `${index + 1}. ${address.address} (ID: ${address.addressId})\n` +
              `   ${address.wardName ?? `Phường/xã ${address.wardId}`}, ` +
              `${address.provinceName ?? `Tỉnh/thành ${address.provinceId}`}`,
            )),
        ...(addresses.length > 10
          ? [`Còn ${addresses.length - 10} địa chỉ khác chưa hiển thị.`]
          : []),
      ].join('\n');
    }

    if (command === '/location') {
      if (args.length !== 2) {
        throw new BadRequestException(
          'Dùng: /location <address_id> <old_store_id> (xem address_id bằng /profile)',
        );
      }
      const result = await this.commerce.prepareDeliveryLocation(
        telegramUserId,
        {
          existingAddressId: this.parsePositiveInteger(
            args[0],
            'address_id',
          ),
          oldStoreId: this.parsePositiveInteger(args[1], 'old_store_id'),
        },
      );
      return [
        `Đã thiết lập địa chỉ giao hàng: ${result.address.address}.`,
        `Cửa hàng BHX: ${result.selectedStore.StoreName} (ID: ${result.selectedStore.StoreId}).`,
        'Giờ có thể tìm sản phẩm bằng /search <từ khóa>.',
      ].join('\n');
    }

    if (command === '/search') {
      const keywords = args.join(' ').trim();
      if (!keywords) {
        throw new BadRequestException('Dùng: /search <từ khóa>');
      }
      const products = await this.commerce.searchProducts(
        telegramUserId,
        keywords,
      );
      if (products.length === 0) {
        return `Không tìm thấy sản phẩm cho: ${keywords}`;
      }
      return [
        `Kết quả tìm kiếm "${keywords}" (dùng /add <product_id> [số lượng]):`,
        ...products.map(
          (product, index) =>
            `${index + 1}. ${product.name}\n` +
            `   ID: ${product.productId} | ${product.price.toLocaleString('vi-VN')} đ`,
        ),
      ].join('\n');
    }

    if (command === '/add') {
      if (args.length < 1 || args.length > 2) {
        throw new BadRequestException(
          'Dùng: /add <product_id> [số lượng]',
        );
      }
      const productId = this.parsePositiveInteger(args[0], 'product_id');
      const quantity =
        args.length === 2
          ? this.parsePositiveInteger(args[1], 'số lượng')
          : 1;
      const cart = await this.commerce.addToCart(
        telegramUserId,
        productId,
        quantity,
      );
      const line = cart.Cart?.ListCartItemBuy?.find(
        (item) => item.Id === productId,
      );
      if (!line) {
        throw new BadGatewayException(
          'BHX Add response did not include the requested product',
        );
      }
      return `Đã thêm ${line.Name ?? `sản phẩm ${productId}`} vào giỏ. Số lượng hiện tại: ${line.QuantityInCart}.`;
    }

    return 'Chưa hỗ trợ câu lệnh này. Gửi /help để xem hướng dẫn.';
  }

  private parsePositiveInteger(value: string, name: string): number {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      throw new BadRequestException(`${name} phải là số nguyên dương`);
    }
    return parsed;
  }

  private extractServings(
    requestText: string,
  ): { servings: number; assumed: boolean } {
    const numberPattern =
      '(\\d+|một|hai|ba|bốn|tư|năm|sáu|bảy|tám|chín|mười)';
    const peopleMatch = requestText.match(
      new RegExp(
        `(?:^|\\s)${numberPattern}\\s*người(?:\\s+ăn)?(?=$|[\\s,.!?;:])`,
        'iu',
      ),
    );
    const portionMatch = requestText.match(
      new RegExp(
        `(?:^|\\s)${numberPattern}\\s*(?:phần|suất)(?=$|[\\s,.!?;:])`,
        'iu',
      ),
    );
    const match = peopleMatch ?? portionMatch;
    if (!match) {
      return { servings: DEFAULT_MEAL_SERVINGS, assumed: true };
    }

    const count = match[1].toLocaleLowerCase('vi');
    const servings = /^\d+$/.test(count)
      ? Number(count)
      : VIETNAMESE_NUMBER_WORDS[count];
    if (!Number.isInteger(servings) || servings < 1 || servings > 10) {
      throw new BadRequestException(
        'Số người ăn phải từ 1 đến 10. Vui lòng nhập rõ, ví dụ "4 người".',
      );
    }
    return { servings, assumed: false };
  }

  private async sendMessage(
    chatId: number,
    text: string,
    showLargeLinkPreview = false,
  ): Promise<void> {
    await this.telegramRequest('sendMessage', {
      chat_id: chatId,
      text,
      ...(showLargeLinkPreview
        ? {
            link_preview_options: {
              is_disabled: false,
              prefer_large_media: true,
            },
          }
        : {}),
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
