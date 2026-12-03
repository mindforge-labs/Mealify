import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  OnModuleDestroy,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { BHX_AUTH_PORT, BhxAuthPort } from '../bhx/bhx-auth.contract';
import { CredentialCryptoService } from './credential-crypto.service';

const MAX_ACCESS_TOKEN_TTL_SECONDS = 270;

interface PendingOtp {
  phoneNumber: string;
  sessionId: string;
  deviceId: string;
  expiresAt: string;
}

interface SessionSnapshot {
  state: string;
  rootContext: Record<string, unknown>;
}

interface AccessTokenCacheEntry {
  accessToken: string;
  customerId: string;
  deviceId: string;
  cartId?: string;
  expiresAt: number;
}

export interface AuthenticatedBhxContext {
  accessToken: string;
  customerId: string;
  deviceId: string;
  cartId?: string;
}

@Injectable()
export class BhxAuthService implements OnModuleDestroy {
  private readonly accessTokens = new Map<string, AccessTokenCacheEntry>();
  private readonly userLocks = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(BHX_AUTH_PORT) private readonly bhx: BhxAuthPort,
    private readonly credentialCrypto: CredentialCryptoService,
  ) {}

  async requestOtp(
    telegramUserId: string,
    phoneNumber: string,
  ): Promise<{ expiresAt: string }> {
    this.validateTelegramUserId(telegramUserId);
    const normalizedPhone = this.normalizePhoneNumber(phoneNumber);

    return this.withUserLock(telegramUserId, async () => {
      const session = await this.loadSession(telegramUserId);
      const account = await this.prisma.bhxAccount.findUnique({
        where: { telegramUserId },
      });
      const priorPending = this.pendingOtp(session.rootContext);
      const deviceId =
        account?.deviceId ?? priorPending?.deviceId ?? randomUUID();
      const request = { phoneNumber: normalizedPhone, deviceId };
      if (!(await this.bhx.checkPhoneExists(request))) {
        throw new UnauthorizedException(
          'No BHX account exists for the supplied phone number',
        );
      }
      const response = await this.bhx.createOtpSession({
        phoneNumber: normalizedPhone,
        deviceId,
      });
      const expiresAt = new Date(
        Date.now() + response.expiresIn * 1000,
      ).toISOString();
      const nextContext = {
        ...session.rootContext,
        auth: {
          ...this.record(session.rootContext['auth']),
          pendingOtp: {
            phoneNumber: normalizedPhone,
            sessionId: response.sessionId,
            deviceId,
            expiresAt,
          } satisfies PendingOtp,
        },
      };
      await this.saveSession(telegramUserId, session, nextContext);
      return { expiresAt };
    });
  }

  async verifyOtp(
    telegramUserId: string,
    otp: string,
  ): Promise<{ customerId: string; phoneNumber: string }> {
    this.validateTelegramUserId(telegramUserId);
    if (!/^\d{4,8}$/.test(otp)) {
      throw new BadRequestException('OTP must contain 4 to 8 digits');
    }

    return this.withUserLock(telegramUserId, async () => {
      const session = await this.loadSession(telegramUserId);
      const pending = this.pendingOtp(session.rootContext);
      if (!pending) {
        throw new ConflictException(
          'Request a BHX OTP before verifying the code',
        );
      }

      const expiresAt = Date.parse(pending.expiresAt);
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        await this.saveSession(
          telegramUserId,
          session,
          this.withoutPendingOtp(session.rootContext),
        );
        throw new ConflictException('BHX OTP session has expired; request a new code');
      }
      const result = await this.bhx.verifyOtp({
        sessionId: pending.sessionId,
        otp,
        deviceId: pending.deviceId,
      });
      if (!result.identityKey) {
        throw new BadGatewayException(
          'BHX verification response is missing identityKey',
        );
      }
      if (!result.refreshTokenCookie) {
        throw new BadGatewayException(
          'BHX verification response did not set kc_refresh_token',
        );
      }

      const encryptedCookie = this.credentialCrypto.encrypt(
        result.refreshTokenCookie,
      );
      const encryptedCartId = result.cartIdCookie
        ? this.credentialCrypto.encrypt(result.cartIdCookie)
        : undefined;
      const account = await this.prisma.bhxAccount.upsert({
        where: { telegramUserId },
        create: {
          telegramUserId,
          phoneNumber: pending.phoneNumber,
          customerId: result.customerId,
          deviceId: pending.deviceId,
          refreshTokenCiphertext: encryptedCookie,
          identityKey: result.identityKey,
          ...(encryptedCartId ? { cartIdCiphertext: encryptedCartId } : {}),
        },
        update: {
          phoneNumber: pending.phoneNumber,
          customerId: result.customerId,
          deviceId: pending.deviceId,
          refreshTokenCiphertext: encryptedCookie,
          identityKey: result.identityKey,
          ...(encryptedCartId ? { cartIdCiphertext: encryptedCartId } : {}),
        },
      });
      await this.saveSession(
        telegramUserId,
        session,
        this.withoutPendingOtp(session.rootContext),
      );
      this.cacheToken(
        telegramUserId,
        result.accessToken,
        account,
        result.expiresIn,
        result.cartIdCookie ??
          this.decryptOptionalCartId(account.cartIdCiphertext),
      );
      return {
        customerId: result.customerId,
        phoneNumber: pending.phoneNumber,
      };
    });
  }

  async getAuthenticatedContext(
    telegramUserId: string,
  ): Promise<AuthenticatedBhxContext> {
    this.validateTelegramUserId(telegramUserId);
    const cached = this.getCachedToken(telegramUserId);
    if (cached) {
      return cached;
    }

    return this.withUserLock(telegramUserId, async () => {
      const token = this.getCachedToken(telegramUserId);
      if (token) {
        return token;
      }

      const account = await this.prisma.bhxAccount.findUnique({
        where: { telegramUserId },
      });
      if (
        !account?.customerId ||
        !account.deviceId ||
        !account.phoneNumber ||
        !account.refreshTokenCiphertext
      ) {
        throw new UnauthorizedException(
          'BHX account is missing login credentials; link and authenticate it again',
        );
      }

      const refreshTokenCookie = this.credentialCrypto.decrypt(
        account.refreshTokenCiphertext,
      );
      const result = await this.bhx.refreshAccessToken({
        refreshTokenCookie,
        customerId: account.customerId,
        deviceId: account.deviceId,
        phoneNumber: account.phoneNumber,
      });
      if (result.customerId !== account.customerId) {
        throw new UnauthorizedException(
          'BHX refresh returned a different customer account',
        );
      }

      if (result.refreshTokenCookie || result.cartIdCookie) {
        const data = {
          ...(result.refreshTokenCookie
            ? {
                refreshTokenCiphertext: this.credentialCrypto.encrypt(
                  result.refreshTokenCookie,
                ),
              }
            : {}),
          ...(result.cartIdCookie
            ? {
                cartIdCiphertext: this.credentialCrypto.encrypt(
                  result.cartIdCookie,
                ),
              }
            : {}),
        };
        await this.prisma.bhxAccount.update({
          where: { telegramUserId },
          data,
        });
      }
      this.cacheToken(
        telegramUserId,
        result.accessToken,
        account,
        result.expiresIn,
        result.cartIdCookie ??
          this.decryptOptionalCartId(account.cartIdCiphertext),
      );
      return {
        accessToken: result.accessToken,
        customerId: account.customerId,
        deviceId: account.deviceId,
        ...(result.cartIdCookie
          ? { cartId: result.cartIdCookie }
          : this.optionalCartId(account.cartIdCiphertext)),
      };
    });
  }

  async cancelPendingLogin(telegramUserId: string): Promise<void> {
    this.validateTelegramUserId(telegramUserId);
    await this.withUserLock(telegramUserId, async () => {
      const session = await this.loadSession(telegramUserId);
      await this.saveSession(
        telegramUserId,
        session,
        this.withoutPendingOtp(session.rootContext),
      );
    });
  }

  onModuleDestroy(): void {
    this.accessTokens.clear();
  }

  private getCachedToken(
    telegramUserId: string,
  ): AuthenticatedBhxContext | undefined {
    const entry = this.accessTokens.get(telegramUserId);
    if (!entry || entry.expiresAt <= Date.now()) {
      this.accessTokens.delete(telegramUserId);
      return undefined;
    }
    return {
      accessToken: entry.accessToken,
      customerId: entry.customerId,
      deviceId: entry.deviceId,
      ...(entry.cartId ? { cartId: entry.cartId } : {}),
    };
  }

  private cacheToken(
    telegramUserId: string,
    accessToken: string,
    account: { customerId: string | null; deviceId: string | null },
    expiresIn: number,
    cartId?: string,
  ): void {
    if (
      !account.customerId ||
      !account.deviceId ||
      !Number.isSafeInteger(expiresIn) ||
      expiresIn <= 0
    ) {
      throw new BadGatewayException(
        'BHX returned invalid access-token session metadata',
      );
    }
    this.accessTokens.set(telegramUserId, {
      accessToken,
      customerId: account.customerId,
      deviceId: account.deviceId,
      ...(cartId ? { cartId } : {}),
      expiresAt:
        Date.now() +
        Math.min(expiresIn, MAX_ACCESS_TOKEN_TTL_SECONDS) * 1000,
    });
  }

  private decryptOptionalCartId(
    ciphertext: string | null | undefined,
  ): string | undefined {
    if (!ciphertext) {
      return undefined;
    }
    return this.credentialCrypto.decrypt(ciphertext);
  }

  private optionalCartId(
    ciphertext: string | null | undefined,
  ): { cartId?: string } {
    const cartId = this.decryptOptionalCartId(ciphertext);
    return cartId ? { cartId } : {};
  }

  private async loadSession(
    telegramUserId: string,
  ): Promise<SessionSnapshot> {
    const session = await this.prisma.conversationSession.upsert({
      where: { telegramUserId },
      create: {
        telegramUserId,
        state: 'IDLE',
        contextJson: {},
      },
      update: {},
    });
    return {
      state: session.state,
      rootContext: this.record(session.contextJson),
    };
  }

  private async saveSession(
    telegramUserId: string,
    session: SessionSnapshot,
    rootContext: Record<string, unknown>,
  ): Promise<void> {
    await this.prisma.conversationSession.update({
      where: { telegramUserId },
      data: {
        state: session.state,
        contextJson: this.toInputJsonObject(rootContext),
      },
    });
  }

  private pendingOtp(context: Record<string, unknown>): PendingOtp | undefined {
    const auth = this.record(context['auth']);
    const pending = auth['pendingOtp'];
    if (
      !this.isRecord(pending) ||
      typeof pending['phoneNumber'] !== 'string' ||
      typeof pending['sessionId'] !== 'string' ||
      pending['sessionId'].length === 0 ||
      typeof pending['deviceId'] !== 'string' ||
      pending['deviceId'].length === 0 ||
      typeof pending['expiresAt'] !== 'string'
    ) {
      return undefined;
    }
    return {
      phoneNumber: pending['phoneNumber'],
      sessionId: pending['sessionId'],
      deviceId: pending['deviceId'],
      expiresAt: pending['expiresAt'],
    };
  }

  private withoutPendingOtp(
    rootContext: Record<string, unknown>,
  ): Record<string, unknown> {
    const nextContext = { ...rootContext };
    const auth = this.record(rootContext['auth']);
    const { pendingOtp: _pendingOtp, ...remainingAuth } = auth;
    if (Object.keys(remainingAuth).length === 0) {
      delete nextContext['auth'];
    } else {
      nextContext['auth'] = remainingAuth;
    }
    return nextContext;
  }

  private toInputJsonObject(
    value: Record<string, unknown>,
  ): Prisma.InputJsonObject {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [
        key,
        item === null ? null : this.toInputJsonValue(item),
      ]);
    return Object.fromEntries(entries) as Prisma.InputJsonObject;
  }

  private toInputJsonValue(value: unknown): Prisma.InputJsonValue {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return value;
    }
    if (Array.isArray(value)) {
      return value.map((item) =>
        item === null ? null : this.toInputJsonValue(item),
      );
    }
    if (this.isRecord(value)) {
      return this.toInputJsonObject(value);
    }
    throw new BadRequestException(
      'Conversation context contains a non-JSON value',
    );
  }

  private normalizePhoneNumber(phoneNumber: string): string {
    const normalizedPhone = phoneNumber.trim().replace(/[\s()-]/g, '');
    if (!/^\+?\d{9,15}$/.test(normalizedPhone)) {
      throw new BadRequestException(
        'Provide a valid BHX phone number, including country code if needed',
      );
    }
    return normalizedPhone;
  }

  private requirePositiveInteger(value: number, name: string): void {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new BadRequestException(`${name} must be a positive integer`);
    }
  }

  private validateTelegramUserId(telegramUserId: string): void {
    if (!/^\d{1,32}$/.test(telegramUserId)) {
      throw new BadRequestException(
        'telegramUserId must be a numeric Telegram ID',
      );
    }
  }

  private record(value: unknown): Record<string, unknown> {
    return this.isRecord(value) ? value : {};
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private async withUserLock<T>(
    telegramUserId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    let release!: () => void;
    const previous = this.userLocks.get(telegramUserId) ?? Promise.resolve();
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.userLocks.set(telegramUserId, current);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.userLocks.get(telegramUserId) === current) {
        this.userLocks.delete(telegramUserId);
      }
    }
  }
}
