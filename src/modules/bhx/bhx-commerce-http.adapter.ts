import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BhxAddress,
  BhxCallContext,
  BhxCommercePort,
  BhxFullProfile,
} from './bhx-commerce.contract';
import { UnconfiguredBhxCommerceAdapter } from './unconfigured-bhx-commerce.adapter';

const DEFAULT_BHX_API_BASE_URL = 'https://api.bachhoaxanh.com';
const FULL_PROFILE_PATH =
  '/gw/bhx-api-identity/api/v1/profile/full-profile';

@Injectable()
export class BhxCommerceHttpAdapter extends UnconfiguredBhxCommerceAdapter implements BhxCommercePort {
  constructor(private readonly config: ConfigService) {
    super();
  }

  override async getFullProfile(
    context: BhxCallContext,
  ): Promise<BhxFullProfile> {
    if (!context.accessToken || !context.customerId || !context.deviceId) {
      throw new UnauthorizedException(
        'An authenticated BHX context is required to fetch the profile',
      );
    }

    const apiKey = this.config.get<string>('BHX_X_API_KEY')?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'BHX_X_API_KEY is required for BHX profile requests',
      );
    }

    const baseUrl =
      this.config.get<string>('BHX_API_BASE_URL')?.trim() ||
      DEFAULT_BHX_API_BASE_URL;
    let url: URL;
    try {
      url = new URL(FULL_PROFILE_PATH, baseUrl);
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
        'BHX profile requests require an HTTPS API URL',
      );
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: {
          accept: 'application/json, text/plain, */*',
          authorization: `Bearer ${context.accessToken}`,
          'customer-id': context.customerId,
          deviceid: context.deviceId,
          origin: 'https://www.bachhoaxanh.com',
          platform: 'webnew',
          referer:
            'https://www.bachhoaxanh.com/dang-nhap?afterFinished=/dang-nhap',
          'referer-url':
            'https://www.bachhoaxanh.com/dang-nhap?afterFinished=/dang-nhap',
          reversehost: 'http://bhxapi.live',
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0',
          xapikey: apiKey,
        },
      });
    } catch {
      throw new BadGatewayException(
        'Unable to reach the BHX profile API',
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new BadGatewayException(
        'BHX profile API returned invalid JSON',
      );
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new UnauthorizedException(
          `BHX rejected the profile request (HTTP ${response.status})`,
        );
      }
      throw new BadGatewayException(
        `BHX profile API rejected the request (HTTP ${response.status})`,
      );
    }

    const envelope = this.record(payload);
    if (envelope['isSuccess'] === false) {
      throw new BadGatewayException(
        'BHX profile API reported an unsuccessful response',
      );
    }
    const profile = this.record(envelope['data'] ?? payload);
    if (
      typeof profile['fullName'] !== 'string' ||
      typeof profile['phoneNumber'] !== 'string' ||
      !Array.isArray(profile['addressReceiver'])
    ) {
      throw new BadGatewayException(
        'BHX profile response does not match the API contract',
      );
    }

    return {
      fullName: profile['fullName'],
      phoneNumber: profile['phoneNumber'],
      addressReceiver: profile['addressReceiver'].map((address) =>
        this.parseAddress(address),
      ),
    };
  }

  private parseAddress(value: unknown): BhxAddress {
    const address = this.record(value);
    const addressId = address['addressId'];
    const addressText = address['address'];
    const provinceId = address['provinceId'];
    const wardId = address['wardId'];
    const lat = address['lat'];
    const lng = address['lng'];
    const districtId = address['districtId'];
    const provinceName = address['provinceName'];
    const wardName = address['wardName'];

    if (
      typeof addressId !== 'number' ||
      !Number.isSafeInteger(addressId) ||
      typeof addressText !== 'string' ||
      typeof provinceId !== 'number' ||
      !Number.isSafeInteger(provinceId) ||
      typeof wardId !== 'number' ||
      !Number.isSafeInteger(wardId) ||
      !this.isCoordinate(lat) ||
      !this.isCoordinate(lng) ||
      (districtId !== undefined &&
        (typeof districtId !== 'number' ||
          !Number.isSafeInteger(districtId))) ||
      (provinceName !== undefined && typeof provinceName !== 'string') ||
      (wardName !== undefined && typeof wardName !== 'string')
    ) {
      throw new BadGatewayException(
        'BHX profile address does not match the API contract',
      );
    }

    return {
      addressId,
      address: addressText,
      provinceId,
      wardId,
      lat,
      lng,
      ...(districtId !== undefined ? { districtId } : {}),
      ...(provinceName !== undefined ? { provinceName } : {}),
      ...(wardName !== undefined ? { wardName } : {}),
    };
  }

  private isCoordinate(value: unknown): value is string | number {
    return (
      (typeof value === 'string' && value.length > 0) ||
      (typeof value === 'number' && Number.isFinite(value))
    );
  }

  private record(value: unknown): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new BadGatewayException(
        'BHX profile API returned an invalid response shape',
      );
    }
    return value as Record<string, unknown>;
  }
}
