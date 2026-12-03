export const BHX_COMMERCE_PORT = Symbol('BHX_COMMERCE_PORT');

export interface BhxCallContext {
  telegramUserId: string;
  accessToken?: string;
  customerId?: string;
  deviceId?: string;
  phoneNumber?: string;
  cartId?: string;
}

export interface BhxCoordinates {
  lat: number;
  lng: number;
}

export interface BhxAddressInput {
  address: string;
  provinceId: number;
  wardId: number;
}

export interface BhxAddress extends BhxAddressInput {
  addressId: number;
  districtId?: number;
  lat: string | number;
  lng: string | number;
  provinceName?: string;
  wardName?: string;
}

export interface BhxFullProfile {
  fullName: string;
  phoneNumber: string;
  addressReceiver: BhxAddress[];
}

export interface CreateDeliveryAddressRequest extends BhxAddressInput {
  countryId: string;
  districtId: number;
  lat: string;
  lng: string;
}

export interface CreateDeliveryAddressResponse {
  addressId: number;
  entityId: number;
}

export interface BhxRecommendedStore {
  StoreId: number;
  StoreName: string;
  Distance: number;
}

export interface RecommendStoresRequest extends BhxCoordinates {
  cartId: string;
  provinceId: number;
  wardId: number;
}

export interface SetCartLocationRequest {
  data: {
    cartId: string;
    OldStore: number;
    lat: number;
    long: number;
    wardId: number;
  };
  provinceId: number;
  storeId: number;
  wardId: number;
}

export interface ProductSearchRequest {
  keywords: string;
  provinceId: number;
  storeId: number;
  wardId: number;
  pageIndex: number;
  pageSize: number;
  userId: number;
}

export interface BhxProduct {
  productId: number;
  name: string;
  productType: number;
  scenario: number;
  price: number;
}

export interface AddCartRequest {
  provinceId: number;
  wardId: number;
  districtId: number;
  storeId: number;
  cartId: string;
  productId: number;
  quantity: number;
  productType: number;
  scenario: number;
  preDateBuy: string;
  listPromotion: unknown[];
}

export interface BhxCartLine {
  GuildId?: string;
  Id: number;
  QuantityInCart: number;
  Name?: string;
  Price?: number;
}

export interface BhxDeliverySlot {
  Id: number;
  Text: string;
  ShippingCost: number;
  DeliveryTypeValue: string;
}

export interface BhxCartSnapshot {
  CartId?: string;
  Cart?: {
    ListCartItemBuy?: BhxCartLine[];
  };
  GroupSOStep2InCart?: {
    ListCartItemBuy?: BhxCartLine[];
  };
  CartTotal?: {
    Total?: number;
    SumTotal?: number;
  };
  GroupDelivery?: {
    ListDeliveryTimeline?: BhxDeliverySlot[];
  };
}

export interface AddCartResponse {
  CartId: string;
  Cart?: {
    ListCartItemBuy?: BhxCartLine[];
  };
}

export interface UpdateCartItemRequest {
  cartId: string;
  guid: string;
  quantity: number;
}

export interface UpdateCartItemResponse {
  QuantityInCart: number;
  WarningMessage?: string;
}

export interface RemoveCartItemRequest {
  data: {
    cartId: string;
    guid: string;
    productId: number;
  };
}

export interface GetCartRequest {
  provinceId: number;
  wardId: number;
  storeId: number;
  data: {
    cartId: string;
  };
}

export interface ValidateCartRequest {
  provinceId: number;
  wardId: number;
  districtId: number;
  storeId: number;
  token: string;
  us: string;
  data: {
    cartId: string;
    wardId: number;
  };
}

export interface ValidateCartResponse {
  MessageValidate: string;
  MessageBill: string;
  isBillPromotion: boolean;
}

export type DeliveryMethod = 0 | 1;

export interface SelectDeliveryMethodRequest {
  data: {
    cartId: string;
    method: DeliveryMethod;
    wardId: number;
  };
}

export interface SubmitOrderRequest {
  provinceId: number;
  wardId: number;
  storeId: number;
  data: {
    CustomerName: string;
    CustomerPhone: string;
    CartId: string;
    AddressSubmit: {
      ShipAddressId: number;
    };
    PaymentSubmit: {
      PaymentTypeCustomer: 25;
    };
    timeSelectId: number;
  };
}

export interface SubmitOrderResponse {
  OrderId: number;
  TokenReview: string;
  CustomerDemand: string;
}

export interface GeneratePaymentQrRequest {
  crmSaleOrderID: string;
  CustomerDemand: string;
  wardId: number;
}

export interface PaymentQrResponse {
  bankName: string;
  bankAccount: string;
  syntax: string;
  qrCodeData: string;
}

export interface CheckPaymentRequest {
  crmSaleOrderID: string;
  CustomerDemand: string;
  wardId: number;
}

export interface CheckPaymentResponse {
  code: number;
  isSuccess: boolean;
}

export interface CancelOrderRequest {
  saleOrderId: number;
  phoneOrder: string;
  tokenOrder: string;
  demandId: string;
  wardId: number;
}

export interface CancelOrderResponse {
  isSuccess: boolean;
}

export interface BhxCommercePort {
  getFullProfile(context: BhxCallContext): Promise<BhxFullProfile>;
  getLatLngByAddress(
    context: BhxCallContext,
    input: BhxAddressInput,
  ): Promise<BhxCoordinates>;
  createDeliveryAddress(
    context: BhxCallContext,
    input: CreateDeliveryAddressRequest,
  ): Promise<CreateDeliveryAddressResponse>;
  getRecommendedStores(
    context: BhxCallContext,
    input: RecommendStoresRequest,
  ): Promise<BhxRecommendedStore[]>;
  setCartByLocation(
    context: BhxCallContext,
    input: SetCartLocationRequest,
  ): Promise<BhxCartSnapshot>;
  searchProducts(
    context: BhxCallContext,
    input: ProductSearchRequest,
  ): Promise<BhxProduct[]>;
  addToCart(
    context: BhxCallContext,
    input: AddCartRequest,
  ): Promise<AddCartResponse>;
  updateCartItem(
    context: BhxCallContext,
    input: UpdateCartItemRequest,
  ): Promise<UpdateCartItemResponse>;
  removeCartItem(
    context: BhxCallContext,
    input: RemoveCartItemRequest,
  ): Promise<BhxCartSnapshot>;
  getCart(
    context: BhxCallContext,
    input: GetCartRequest,
  ): Promise<BhxCartSnapshot>;
  validateCart(
    context: BhxCallContext,
    input: ValidateCartRequest,
  ): Promise<ValidateCartResponse>;
  selectDeliveryMethod(
    context: BhxCallContext,
    input: SelectDeliveryMethodRequest,
  ): Promise<Record<string, unknown>>;
  submitOrder(
    context: BhxCallContext,
    input: SubmitOrderRequest,
  ): Promise<SubmitOrderResponse>;
  generatePaymentQr(
    context: BhxCallContext,
    input: GeneratePaymentQrRequest,
  ): Promise<PaymentQrResponse>;
  checkPayment(
    context: BhxCallContext,
    input: CheckPaymentRequest,
  ): Promise<CheckPaymentResponse>;
  cancelOrder(
    context: BhxCallContext,
    input: CancelOrderRequest,
  ): Promise<CancelOrderResponse>;
}
