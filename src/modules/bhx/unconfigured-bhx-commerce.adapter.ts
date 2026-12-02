import { ServiceUnavailableException } from '@nestjs/common';
import {
  AddCartRequest,
  AddCartResponse,
  BhxCallContext,
  BhxCartSnapshot,
  BhxCommercePort,
  BhxCoordinates,
  BhxFullProfile,
  BhxProduct,
  BhxRecommendedStore,
  CancelOrderRequest,
  CancelOrderResponse,
  CheckPaymentRequest,
  CheckPaymentResponse,
  CreateDeliveryAddressRequest,
  CreateDeliveryAddressResponse,
  GeneratePaymentQrRequest,
  GetCartRequest,
  PaymentQrResponse,
  ProductSearchRequest,
  RecommendStoresRequest,
  RemoveCartItemRequest,
  SelectDeliveryMethodRequest,
  SetCartLocationRequest,
  SubmitOrderRequest,
  SubmitOrderResponse,
  UpdateCartItemRequest,
  UpdateCartItemResponse,
  ValidateCartRequest,
  ValidateCartResponse,
} from './bhx-commerce.contract';

export class UnconfiguredBhxCommerceAdapter implements BhxCommercePort {
  getFullProfile(_context: BhxCallContext): Promise<BhxFullProfile> {
    return this.notConfigured('getFullProfile');
  }

  getLatLngByAddress(
    _context: BhxCallContext,
    _input: { address: string; provinceId: number; wardId: number },
  ): Promise<BhxCoordinates> {
    return this.notConfigured('getLatLngByAddress');
  }

  createDeliveryAddress(
    _context: BhxCallContext,
    _input: CreateDeliveryAddressRequest,
  ): Promise<CreateDeliveryAddressResponse> {
    return this.notConfigured('createDeliveryAddress');
  }

  getRecommendedStores(
    _context: BhxCallContext,
    _input: RecommendStoresRequest,
  ): Promise<BhxRecommendedStore[]> {
    return this.notConfigured('getRecommendedStores');
  }

  setCartByLocation(
    _context: BhxCallContext,
    _input: SetCartLocationRequest,
  ): Promise<BhxCartSnapshot> {
    return this.notConfigured('setCartByLocation');
  }

  searchProducts(
    _context: BhxCallContext,
    _input: ProductSearchRequest,
  ): Promise<BhxProduct[]> {
    return this.notConfigured('searchProducts');
  }

  addToCart(
    _context: BhxCallContext,
    _input: AddCartRequest,
  ): Promise<AddCartResponse> {
    return this.notConfigured('addToCart');
  }

  updateCartItem(
    _context: BhxCallContext,
    _input: UpdateCartItemRequest,
  ): Promise<UpdateCartItemResponse> {
    return this.notConfigured('updateCartItem');
  }

  removeCartItem(
    _context: BhxCallContext,
    _input: RemoveCartItemRequest,
  ): Promise<BhxCartSnapshot> {
    return this.notConfigured('removeCartItem');
  }

  getCart(
    _context: BhxCallContext,
    _input: GetCartRequest,
  ): Promise<BhxCartSnapshot> {
    return this.notConfigured('getCart');
  }

  validateCart(
    _context: BhxCallContext,
    _input: ValidateCartRequest,
  ): Promise<ValidateCartResponse> {
    return this.notConfigured('validateCart');
  }

  selectDeliveryMethod(
    _context: BhxCallContext,
    _input: SelectDeliveryMethodRequest,
  ): Promise<Record<string, unknown>> {
    return this.notConfigured('selectDeliveryMethod');
  }

  submitOrder(
    _context: BhxCallContext,
    _input: SubmitOrderRequest,
  ): Promise<SubmitOrderResponse> {
    return this.notConfigured('submitOrder');
  }

  generatePaymentQr(
    _context: BhxCallContext,
    _input: GeneratePaymentQrRequest,
  ): Promise<PaymentQrResponse> {
    return this.notConfigured('generatePaymentQr');
  }

  checkPayment(
    _context: BhxCallContext,
    _input: CheckPaymentRequest,
  ): Promise<CheckPaymentResponse> {
    return this.notConfigured('checkPayment');
  }

  cancelOrder(
    _context: BhxCallContext,
    _input: CancelOrderRequest,
  ): Promise<CancelOrderResponse> {
    return this.notConfigured('cancelOrder');
  }

  private notConfigured(operation: string): never {
    throw new ServiceUnavailableException(
      `BHX commerce adapter is not configured: ${operation}`,
    );
  }
}
