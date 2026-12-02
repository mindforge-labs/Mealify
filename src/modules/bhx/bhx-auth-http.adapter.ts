import {
  BadGatewayException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BhxAuthPort,
  BhxAuthResult,
  CheckBhxPhoneRequest,
  CreateOtpSessionRequest,
  CreateOtpSessionResponse,
  RefreshAccessTokenRequest,
  VerifyOtpRequest,
} from './bhx-auth.contract';

const DEFAULT_BHX_API_BASE_URL = 'https://api.bachhoaxanh.com';
const CHECK_PHONE_EXISTS_PATH =
  '/gw/bhx-api-identity/api/v1/profile/adhoc/is-exist';
const CREATE_OTP_SESSION_PATH =
  '/gw/bhx-api-identity/api/v1/auth/aio/sessions';
const VERIFY_OTP_PATH = '/gw/bhx-api-identity/api/v1/auth/aio/verify';
const REFRESH_TOKEN_PATH =
  '/gw/bhx-api-identity/api/v1/auth/aio/refresh-token';

interface BhxResponse {
  data: unknown;
  setCookies: string[];
}

@Injectable()
export class BhxAuthHttpAdapter implements BhxAuthPort {
  constructor(private readonly config: ConfigService) {}

  async checkPhoneExists(
    request: CheckBhxPhoneRequest,
  ): Promise<boolean> {
    const response = await this.request(
      'GET',
      CHECK_PHONE_EXISTS_PATH,
      undefined,
      {
        deviceId: request.deviceId,
        query: { phoneNumber: request.phoneNumber },
      },
    );
    if (typeof response.data !== 'boolean') {
      throw new BadGatewayException(
        'BHX phone-existence response has an invalid shape',
      );
    }
    return response.data;
  }

  async createOtpSession(
    request: CreateOtpSessionRequest,
  ): Promise<CreateOtpSessionResponse> {
    const response = await this.request(
      'POST',
      CREATE_OTP_SESSION_PATH,
      { phoneNumber: request.phoneNumber },
      { deviceId: request.deviceId },
    );
    if (!this.isRecord(response.data)) {
      throw new BadGatewayException(
        'BHX OTP session response has an invalid shape',
      );
    }
    const sessionId = response.data['sessionId'];
    const expiresIn = response.data['expiresIn'];
    if (
      typeof sessionId !== 'string' ||
      sessionId.length === 0 ||
      typeof expiresIn !== 'number' ||
      !Number.isSafeInteger(expiresIn) ||
      expiresIn <= 0
    ) {
      throw new BadGatewayException(
        'BHX OTP session response has an invalid shape',
      );
    }
    return { sessionId, expiresIn };
  }

  async verifyOtp(request: VerifyOtpRequest): Promise<BhxAuthResult> {
    const response = await this.request(
      'POST',
      VERIFY_OTP_PATH,
      request,
      { deviceId: request.deviceId },
    );
    return this.authResult(response, true);
  }

  async refreshAccessToken(
    request: RefreshAccessTokenRequest,
  ): Promise<BhxAuthResult> {
    const response = await this.request(
      'POST',
      REFRESH_TOKEN_PATH,
      undefined,
      { refreshTokenCookie: request.refreshTokenCookie },
    );
    const result = this.authResult(response, false);
    if (result.customerId !== request.customerId) {
      throw new UnauthorizedException(
        'BHX refresh returned a different customer account',
      );
    }
    return result;
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    body?: object,
    options: {
      deviceId?: string;
      refreshTokenCookie?: string;
      query?: Record<string, string>;
    } = {},
  ): Promise<BhxResponse> {
    const apiKey = this.config.get<string>('BHX_X_API_KEY')?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'BHX_X_API_KEY is required for BHX authentication',
      );
    }

    const baseUrl =
      this.config.get<string>('BHX_API_BASE_URL')?.trim() ||
      DEFAULT_BHX_API_BASE_URL;
    let url: URL;
    try {
      url = new URL(path, baseUrl);
      for (const [key, value] of Object.entries(options.query ?? {})) {
        url.searchParams.set(key, value);
      }
    } catch {
      throw new ServiceUnavailableException(
        'BHX_API_BASE_URL is not a valid URL',
      );
    }
    if (
      url.protocol !== 'https:' &&
      url.hostname !== 'localhost' &&
      url.hostname !== '127.0.0.1'
    ) {
      throw new ServiceUnavailableException(
        'BHX authentication requires an HTTPS API URL',
      );
    }

    const headers: Record<string, string> = {
      accept: 'application/json, text/plain, */*',
      'accept-language': 'en-US,en;q=0.9,vi;q=0.8,vi-VN;q=0.7',
      origin: 'https://www.bachhoaxanh.com',
      platform: 'webnew',
      referer: 'https://www.bachhoaxanh.com/dang-nhap?afterFinished=/dang-nhap',
      'referer-url':
        'https://www.bachhoaxanh.com/dang-nhap?afterFinished=/dang-nhap',
      reversehost: 'http://bhxapi.live',
      xapikey: apiKey,
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0',
    };
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (options.deviceId !== undefined) {
      headers.deviceid = options.deviceId;
    }
    if (options.refreshTokenCookie !== undefined) {
      headers.cookie = `kc_refresh_token=${options.refreshTokenCookie}`;
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new BadGatewayException(
        'Unable to reach the BHX authentication API',
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new BadGatewayException(
        'BHX authentication API returned invalid JSON',
      );
    }

    const responseCode =
      this.isRecord(payload) &&
      typeof payload['code'] === 'number' &&
      Number.isSafeInteger(payload['code'])
        ? payload['code']
        : undefined;
    if (
      !response.ok ||
      !this.isRecord(payload) ||
      payload['isSuccess'] !== true ||
      payload['data'] === undefined
    ) {
      if (response.status === 429 || responseCode === 429) {
        throw new HttpException(
          'BHX is rate-limiting authentication requests',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (
        [400, 401].includes(response.status) ||
        responseCode === 400 ||
        responseCode === 401
      ) {
        throw new UnauthorizedException(
          `BHX rejected the authentication request at ${path} (code ${responseCode ?? response.status})`,
        );
      }
      throw new BadGatewayException(
        `BHX authentication API rejected the request at ${path} (HTTP ${response.status}${responseCode === undefined ? '' : `, BHX code ${responseCode}`})`,
      );
    }

    return {
      data: payload['data'],
      setCookies: response.headers.getSetCookie(),
    };
  }

  private authResult(
    response: BhxResponse,
    requireIdentityKey: boolean,
  ): BhxAuthResult {
    if (!this.isRecord(response.data)) {
      throw new BadGatewayException(
        'BHX authentication response has an invalid shape',
      );
    }
    const data = response.data;
    const accessToken = data['accessToken'];
    const expiresIn = data['expiresIn'];
    const customerId = data['customerId'];
    const identityKey = data['identityKey'];
    if (
      typeof accessToken !== 'string' ||
      accessToken.length === 0 ||
      typeof expiresIn !== 'number' ||
      !Number.isSafeInteger(expiresIn) ||
      expiresIn <= 0 ||
      typeof customerId !== 'string' ||
      customerId.length === 0 ||
      (requireIdentityKey &&
        (typeof identityKey !== 'string' || identityKey.length === 0)) ||
      (identityKey !== undefined && typeof identityKey !== 'string')
    ) {
      throw new BadGatewayException(
        'BHX authentication response has an invalid shape',
      );
    }

    return {
      accessToken,
      expiresIn,
      customerId,
      ...(typeof identityKey === 'string' ? { identityKey } : {}),
      refreshTokenCookie: this.readCookie(
        response.setCookies,
        'kc_refresh_token',
      ),
    };
  }

  private readCookie(
    setCookies: string[],
    cookieName: string,
  ): string | undefined {
    for (const setCookie of setCookies) {
      const cookiePair = setCookie.split(';', 1)[0].trim();
      const separatorIndex = cookiePair.indexOf('=');
      if (
        separatorIndex > 0 &&
        cookiePair.slice(0, separatorIndex) === cookieName
      ) {
        const value = cookiePair.slice(separatorIndex + 1);
        return value.length > 0 ? value : undefined;
      }
    }
    return undefined;
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
