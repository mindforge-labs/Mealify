import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AddCartRequest,
  AddCartResponse,
  BhxAddress,
  BhxCallContext,
  BhxCartSnapshot,
  BhxCartLine,
  BhxCommercePort,
  BhxFullProfile,
  BhxProduct,
  BhxRecommendedStore,
  ProductSearchRequest,
  RecommendStoresRequest,
  SetCartLocationRequest,
  ValidateCartRequest,
  ValidateCartResponse,
} from './bhx-commerce.contract';
import { UnconfiguredBhxCommerceAdapter } from './unconfigured-bhx-commerce.adapter';

const DEFAULT_BHX_API_BASE_URL = 'https://api.bachhoaxanh.com';
const FULL_PROFILE_PATH =
  '/gw/bhx-api-identity/api/v1/profile/full-profile';
const RECOMMENDED_STORES_PATH =
  '/gw/cart/api/OrderV2/GetRecommandStores';
const SET_CART_LOCATION_PATH =
  '/gw/cart/api/OrderV2/SetCartByLocation';
const SEARCH_PRODUCTS_PATH = '/gw/search/v2/DataSearch';
const ADD_TO_CART_PATH = '/gw/cart/api/OrderV2/Add';
const VALIDATE_CART_PATH = '/gw/cart/api/OrderV2/validateCart';
const BHX_WEB_ORIGIN = 'https://www.bachhoaxanh.com';
const BHX_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0';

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

    const envelope = this.record(payload, 'profile');
    if (envelope['isSuccess'] === false) {
      throw new BadGatewayException(
        'BHX profile API reported an unsuccessful response',
      );
    }
    const profile = this.record(envelope['data'] ?? payload, 'profile');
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

  override async searchProducts(
    context: BhxCallContext,
    input: ProductSearchRequest,
  ): Promise<BhxProduct[]> {
    const value = await this.commerceRequest(
      context,
      SEARCH_PRODUCTS_PATH,
      'POST',
      input,
      'product search',
    );
    if (!Array.isArray(value)) {
      throw new BadGatewayException(
        'BHX product search response does not match the API contract',
      );
    }

    return value.map((item) => {
      const product = this.record(item, 'product search');
      if (
        typeof product['productId'] !== 'number' ||
        !Number.isSafeInteger(product['productId']) ||
        typeof product['name'] !== 'string' ||
        typeof product['productType'] !== 'number' ||
        !Number.isSafeInteger(product['productType']) ||
        typeof product['scenario'] !== 'number' ||
        !Number.isSafeInteger(product['scenario']) ||
        typeof product['price'] !== 'number' ||
        !Number.isFinite(product['price'])
      ) {
        throw new BadGatewayException(
          'BHX product search result does not match the API contract',
        );
      }
      return {
        productId: product['productId'],
        name: product['name'],
        productType: product['productType'],
        scenario: product['scenario'],
        price: product['price'],
      };
    });
  }

  override async getRecommendedStores(
    context: BhxCallContext,
    input: RecommendStoresRequest,
  ): Promise<BhxRecommendedStore[]> {
    const value = await this.commerceRequest(
      context,
      RECOMMENDED_STORES_PATH,
      'GET',
      undefined,
      'recommended stores',
      {
        lat: input.lat,
        lng: input.lng,
        cartId: input.cartId,
        provinceId: input.provinceId,
        wardId: input.wardId,
      },
    );
    if (!Array.isArray(value)) {
      throw new BadGatewayException(
        'BHX recommended stores response does not match the API contract',
      );
    }

    return value.map((item) => {
      const store = this.record(item, 'recommended stores');
      if (
        typeof store['StoreId'] !== 'number' ||
        !Number.isSafeInteger(store['StoreId']) ||
        typeof store['StoreName'] !== 'string' ||
        typeof store['Distance'] !== 'number' ||
        !Number.isFinite(store['Distance'])
      ) {
        throw new BadGatewayException(
          'BHX recommended store does not match the API contract',
        );
      }
      return {
        StoreId: store['StoreId'],
        StoreName: store['StoreName'],
        Distance: store['Distance'],
      };
    });
  }

  override async setCartByLocation(
    context: BhxCallContext,
    input: SetCartLocationRequest,
  ): Promise<BhxCartSnapshot> {
    const value = await this.commerceRequest(
      context,
      SET_CART_LOCATION_PATH,
      'POST',
      input,
      'set cart location',
    );
    return this.parseCartSnapshot(value);
  }

  override async addToCart(
    context: BhxCallContext,
    input: AddCartRequest,
  ): Promise<AddCartResponse> {
    const value = this.record(
      await this.commerceRequest(
        context,
        ADD_TO_CART_PATH,
        'POST',
        input,
        'add to cart',
      ),
      'add to cart',
    );
    const cartId = value['CartId'];
    const cartGroups = value['Cart'];
    if (
      typeof cartId !== 'string' ||
      cartId.length === 0 ||
      !Array.isArray(cartGroups)
    ) {
      throw new BadGatewayException(
        'BHX Add response does not match the API contract',
      );
    }

    const lines: BhxCartLine[] = [];
    for (const group of cartGroups) {
      const groupRecord = this.record(group, 'add to cart');
      const groupLines = groupRecord['ListCartItemBuy'];
      if (!Array.isArray(groupLines)) {
        throw new BadGatewayException(
          'BHX Add response does not contain cart lines',
        );
      }
      lines.push(...groupLines.map((line) => this.parseCartLine(line)));
    }

    return { CartId: cartId, Cart: { ListCartItemBuy: lines } };
  }

  override async validateCart(
    context: BhxCallContext,
    input: ValidateCartRequest,
  ): Promise<ValidateCartResponse> {
    const value = this.record(
      await this.commerceRequest(
        context,
        VALIDATE_CART_PATH,
        'POST',
        input,
        'cart validation',
      ),
      'cart validation',
    );
    if (
      typeof value['MessageValidate'] !== 'string' ||
      typeof value['MessageBill'] !== 'string' ||
      typeof value['isBillPromotion'] !== 'boolean'
    ) {
      throw new BadGatewayException(
        'BHX validateCart response does not match the API contract',
      );
    }
    return {
      MessageValidate: value['MessageValidate'],
      MessageBill: value['MessageBill'],
      isBillPromotion: value['isBillPromotion'],
    };
  }

  private async commerceRequest(
    context: BhxCallContext,
    path: string,
    method: 'GET' | 'POST',
    body: unknown,
    operation: string,
    query?: Record<string, string | number>,
  ): Promise<unknown> {
    if (
      !context.accessToken ||
      !context.customerId ||
      !context.deviceId ||
      !context.phoneNumber
    ) {
      throw new UnauthorizedException(
        `An authenticated BHX context is required for ${operation}`,
      );
    }

    const apiKey = this.config.get<string>('BHX_X_API_KEY')?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'BHX_X_API_KEY is required for BHX commerce requests',
      );
    }

    const baseUrl =
      this.config.get<string>('BHX_API_BASE_URL')?.trim() ||
      DEFAULT_BHX_API_BASE_URL;
    let url: URL;
    try {
      url = new URL(path, baseUrl);
      for (const [key, value] of Object.entries(query ?? {})) {
        url.searchParams.set(key, String(value));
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
        'BHX commerce requests require an HTTPS API URL',
      );
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          accept: 'application/json, text/plain, */*',
          authorization: `Bearer ${context.accessToken}`,
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          'customer-id': context.customerId,
          deviceid: context.deviceId,
          origin: BHX_WEB_ORIGIN,
          platform: 'webnew',
          referer: `${BHX_WEB_ORIGIN}/`,
          'referer-url': `${BHX_WEB_ORIGIN}/`,
          reversehost: 'http://bhxapi.live',
          'user-agent': BHX_USER_AGENT,
          username: context.phoneNumber,
          xapikey: apiKey,
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new BadGatewayException(
        `Unable to reach the BHX ${operation} API`,
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new BadGatewayException(
        `BHX ${operation} API returned invalid JSON`,
      );
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new UnauthorizedException(
          `BHX rejected the ${operation} request (HTTP ${response.status})`,
        );
      }
      throw new BadGatewayException(
        `BHX ${operation} API rejected the request (HTTP ${response.status})`,
      );
    }

    if (Array.isArray(payload)) {
      return payload;
    }
    const envelope = this.record(payload, operation);
    if (
      envelope['isSuccess'] === false ||
      (typeof envelope['ResultCode'] === 'number' &&
        envelope['ResultCode'] !== 0) ||
      (typeof envelope['HttpCode'] === 'number' &&
        envelope['HttpCode'] !== 200)
    ) {
      throw new BadGatewayException(
        `BHX ${operation} API reported an unsuccessful response`,
      );
    }
    return envelope['Value'] ?? envelope['data'] ?? payload;
  }

  private parseCartSnapshot(value: unknown): BhxCartSnapshot {
    const snapshot = this.record(value, 'set cart location');
    const cartId = snapshot['CartId'];
    if (cartId !== undefined && (typeof cartId !== 'string' || !cartId)) {
      throw new BadGatewayException(
        'BHX set cart location response has an invalid CartId',
      );
    }

    const cartValue = snapshot['Cart'];
    let cartLines: BhxCartLine[] | undefined;
    if (Array.isArray(cartValue)) {
      cartLines = cartValue.flatMap((group) => {
        const groupRecord = this.record(group, 'set cart location');
        const lines = groupRecord['ListCartItemBuy'];
        if (!Array.isArray(lines)) {
          throw new BadGatewayException(
            'BHX set cart location response has invalid cart groups',
          );
        }
        return lines.map((line) => this.parseCartLine(line));
      });
    } else if (cartValue !== undefined) {
      const cart = this.record(cartValue, 'set cart location');
      const lines = cart['ListCartItemBuy'];
      if (!Array.isArray(lines)) {
        throw new BadGatewayException(
          'BHX set cart location response has invalid cart lines',
        );
      }
      cartLines = lines.map((line) => this.parseCartLine(line));
    }

    return {
      ...(typeof cartId === 'string' ? { CartId: cartId } : {}),
      ...(cartLines ? { Cart: { ListCartItemBuy: cartLines } } : {}),
    };
  }

  private parseCartLine(value: unknown): BhxCartLine {
    const line = this.record(value, 'add to cart');
    if (
      typeof line['Id'] !== 'number' ||
      !Number.isSafeInteger(line['Id']) ||
      typeof line['QuantityInCart'] !== 'number' ||
      !Number.isSafeInteger(line['QuantityInCart']) ||
      (line['GuildId'] !== undefined &&
        line['GuildId'] !== null &&
        typeof line['GuildId'] !== 'string') ||
      (line['Name'] !== undefined && typeof line['Name'] !== 'string') ||
      (line['Price'] !== undefined &&
        (typeof line['Price'] !== 'number' ||
          !Number.isFinite(line['Price'])))
    ) {
      throw new BadGatewayException(
        'BHX Add cart line does not match the API contract',
      );
    }
    return {
      Id: line['Id'],
      QuantityInCart: line['QuantityInCart'],
      ...(typeof line['GuildId'] === 'string'
        ? { GuildId: line['GuildId'] }
        : {}),
      ...(typeof line['Name'] === 'string' ? { Name: line['Name'] } : {}),
      ...(typeof line['Price'] === 'number' ? { Price: line['Price'] } : {}),
    };
  }

  private parseAddress(value: unknown): BhxAddress {
    const address = this.record(value, 'profile');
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

  private record(
    value: unknown,
    operation: string,
  ): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new BadGatewayException(
        `BHX ${operation} API returned an invalid response shape`,
      );
    }
    return value as Record<string, unknown>;
  }
}
