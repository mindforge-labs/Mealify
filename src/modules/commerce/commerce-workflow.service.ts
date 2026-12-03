import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { BhxAuthService } from '../auth/bhx-auth.service';
import {
  AddCartRequest,
  BhxAddress,
  BhxAddressInput,
  BhxCallContext,
  BhxCartSnapshot,
  BhxCommercePort,
  BhxDeliverySlot,
  BhxProduct,
  BhxRecommendedStore,
  DeliveryMethod,
  ProductSearchRequest,
} from '../bhx/bhx-commerce.contract';
import { BHX_COMMERCE_PORT } from '../bhx/bhx-commerce.contract';
import {
  CommerceEvent,
  CommerceState,
  isCommerceState,
  transitionCommerceState,
} from './commerce-state-machine';

const CONFIRMATION_TTL_MS = 2 * 60 * 1000;

interface CommerceContext extends Record<string, unknown> {
  workflowState?: CommerceState;
}

interface LoadedSession {
  state: string;
  rootContext: Record<string, unknown>;
  commerce: CommerceContext;
}

interface CartItemReference {
  guid: string;
  productId: number;
  quantity: number;
}

interface OrderReference {
  orderId: number;
  tokenReview: string;
  customerDemand: string;
}

interface ConfirmationReference {
  token: string;
  expiresAt: string;
}

export interface PrepareDeliveryLocationInput {
  oldStoreId: number;
  existingAddressId?: number;
  address?: string;
  provinceId?: number;
  wardId?: number;
  districtId?: number;
}

@Injectable()
export class CommerceWorkflowService {
  private readonly userLocks = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: BhxAuthService,
    @Inject(BHX_COMMERCE_PORT)
    private readonly bhx: BhxCommercePort,
  ) {}

  async resetForNewBhxSession(telegramUserId: string): Promise<void> {
    await this.withUserLock(telegramUserId, async () => {
      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      if (
        [
          CommerceState.ORDER_CREATED,
          CommerceState.PAYMENT_PENDING,
          CommerceState.COMPLETED,
          CommerceState.CANCELLED,
        ].includes(currentState)
      ) {
        return;
      }

      await this.saveSession(telegramUserId, session, {
        workflowState: CommerceState.NOT_STARTED,
      });
    });
  }

  async getProfile(telegramUserId: string) {
    await this.requireBhxAccount(telegramUserId);
    const authContext =
      await this.auth.getAuthenticatedContext(telegramUserId);
    return this.bhx.getFullProfile({
      ...this.callContext(telegramUserId),
      ...authContext,
    });
  }

  async prepareDeliveryLocation(
    telegramUserId: string,
    input: PrepareDeliveryLocationInput,
  ) {
    return this.withUserLock(telegramUserId, async () => {
      const account = await this.requireBhxAccount(telegramUserId);
      this.requirePositiveInteger(input.oldStoreId, 'oldStoreId');

      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      if (
        currentState !== CommerceState.NOT_STARTED &&
        currentState !== CommerceState.LOCATION_READY &&
        currentState !== CommerceState.CANCELLED
      ) {
        throw new ConflictException(
          'Delivery location cannot be changed after cart preparation',
        );
      }

      const authContext =
        await this.auth.getAuthenticatedContext(telegramUserId);
      const cartId = authContext.cartId;
      if (!cartId) {
        throw new ConflictException(
          'BHX bhxcid cart cookie is unavailable; confirm it is returned during authentication',
        );
      }
      const bhxContext: BhxCallContext = {
        ...this.callContext(telegramUserId),
        ...authContext,
        ...(account.phoneNumber ? { phoneNumber: account.phoneNumber } : {}),
      };
      const profile = await this.bhx.getFullProfile(bhxContext);
      const address = input.existingAddressId !== undefined
        ? this.findProfileAddress(profile.addressReceiver, input.existingAddressId)
        : await this.createAddressFromInput(input, bhxContext);
      const coordinates = {
        lat: this.toCoordinate(address.lat, 'address.lat'),
        lng: this.toCoordinate(address.lng, 'address.lng'),
      };

      const stores = await this.bhx.getRecommendedStores(
        bhxContext,
        {
          ...coordinates,
          cartId,
          provinceId: address.provinceId,
          wardId: address.wardId,
        },
      );
      const selectedStore = this.nearestStore(stores);
      const cartSnapshot = await this.bhx.setCartByLocation(
        bhxContext,
        {
          data: {
            cartId,
            OldStore: input.oldStoreId,
            lat: coordinates.lat,
            long: coordinates.lng,
            wardId: address.wardId,
          },
          provinceId: address.provinceId,
          storeId: selectedStore.StoreId,
          wardId: address.wardId,
        },
      );

      const workflowState = transitionCommerceState(
        currentState,
        CommerceEvent.LOCATION_PREPARED,
      );
      const commerce: CommerceContext = {
        ...session.commerce,
        workflowState,
        address,
        coordinates,
        provinceId: address.provinceId,
        districtId: address.districtId ?? input.districtId ?? 0,
        wardId: address.wardId,
        cartId: cartSnapshot.CartId ?? cartId,
        oldStoreId: selectedStore.StoreId,
        storeId: selectedStore.StoreId,
        profileName: profile.fullName,
        profilePhone: profile.phoneNumber,
        cartSnapshot,
        cartItems: this.cartItemReferences(cartSnapshot),
        lastProductSearch: [],
        deliverySlots: [],
      };

      await this.saveSession(telegramUserId, session, commerce);
      return { address, selectedStore, cartSnapshot };
    });
  }

  async searchProducts(
    telegramUserId: string,
    keywords: string,
    pageIndex = 0,
    pageSize = 10,
  ): Promise<BhxProduct[]> {
    return this.withUserLock(telegramUserId, async () => {
      const account = await this.requireBhxAccount(telegramUserId);
      this.requireNonEmptyString(keywords, 'keywords');
      this.requireNonNegativeInteger(pageIndex, 'pageIndex');
      this.requirePositiveInteger(pageSize, 'pageSize');

      const session = await this.loadSession(telegramUserId);
      const commerce = session.commerce;
      this.assertLocationReady(commerce);
      const customerId = Number(account.customerId);
      if (!Number.isSafeInteger(customerId) || customerId <= 0) {
        throw new ConflictException('BHX customerId must be a positive integer');
      }

      const request: ProductSearchRequest = {
        keywords,
        provinceId: this.requireNumber(commerce, 'provinceId'),
        storeId: this.requireNumber(commerce, 'storeId'),
        wardId: this.requireNumber(commerce, 'wardId'),
        pageIndex,
        pageSize,
        userId: customerId,
      };
      const products = await this.bhx.searchProducts(
        await this.authenticatedCallContext(
          telegramUserId,
          account.phoneNumber,
        ),
        request,
      );
      await this.saveSession(telegramUserId, session, {
        ...commerce,
        lastProductSearch: products,
      });
      return products;
    });
  }

  async addToCart(
    telegramUserId: string,
    productId: number,
    quantity: number,
  ): Promise<BhxCartSnapshot> {
    return this.withUserLock(telegramUserId, async () => {
      const account = await this.requireBhxAccount(telegramUserId);
      this.requirePositiveInteger(productId, 'productId');
      this.requirePositiveInteger(quantity, 'quantity');

      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      this.assertLocationReady(session.commerce);
      const product = this.findSearchedProduct(session.commerce, productId);
      const request: AddCartRequest = {
        provinceId: this.requireNumber(session.commerce, 'provinceId'),
        wardId: this.requireNumber(session.commerce, 'wardId'),
        districtId: this.readOptionalNumber(session.commerce, 'districtId') ?? 0,
        storeId: this.requireNumber(session.commerce, 'storeId'),
        cartId: this.requireString(session.commerce, 'cartId'),
        productId: product.productId,
        quantity,
        productType: product.productType,
        scenario: product.scenario,
        preDateBuy: '',
        listPromotion: [],
      };
      const response = await this.bhx.addToCart(
        await this.authenticatedCallContext(
          telegramUserId,
          account.phoneNumber,
        ),
        request,
      );
      const cartLine = response.Cart?.ListCartItemBuy?.find(
        (item) => item.Id === productId,
      );
      if (!cartLine?.GuildId) {
        throw new BadGatewayException(
          'BHX Add response did not include GuildId for the added product',
        );
      }

      const cartItems = this.cartItemReferencesFromContext(
        session.commerce,
      ).filter((item) => item.productId !== productId);
      cartItems.push({
        guid: cartLine.GuildId,
        productId,
        quantity: cartLine.QuantityInCart,
      });
      const workflowState = transitionCommerceState(
        currentState,
        CommerceEvent.CART_CHANGED,
      );
      const commerce: CommerceContext = {
        ...session.commerce,
        workflowState,
        cartId: response.CartId,
        cartItems,
        orderConfirmation: undefined,
      };

      await this.saveSession(
        telegramUserId,
        session,
        commerce,
        'CART_READY',
      );
      return {
        CartId: response.CartId,
        Cart: { ListCartItemBuy: response.Cart?.ListCartItemBuy ?? [] },
      };
    });
  }

  async updateCartQuantity(
    telegramUserId: string,
    guid: string,
    quantity: number,
  ) {
    return this.withUserLock(telegramUserId, async () => {
      await this.requireBhxAccount(telegramUserId);
      this.requireNonEmptyString(guid, 'guid');
      this.requirePositiveInteger(quantity, 'quantity');

      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      const cartItems = this.cartItemReferencesFromContext(session.commerce);
      const item = cartItems.find((candidate) => candidate.guid === guid);
      if (!item) {
        throw new NotFoundException('Cart item was not found in the active cart');
      }

      const response = await this.bhx.updateCartItem(
        this.callContext(telegramUserId),
        {
          cartId: this.requireString(session.commerce, 'cartId'),
          guid,
          quantity,
        },
      );
      if (!Number.isSafeInteger(response.QuantityInCart)) {
        throw new BadGatewayException(
          'BHX UpdateCartItem response is missing QuantityInCart',
        );
      }
      const workflowState = transitionCommerceState(
        currentState,
        CommerceEvent.CART_CHANGED,
      );
      const updatedItems = cartItems.map((cartItem) =>
        cartItem.guid === guid
          ? { ...cartItem, quantity: response.QuantityInCart }
          : cartItem,
      );
      await this.saveSession(
        telegramUserId,
        session,
        {
          ...session.commerce,
          workflowState,
          cartItems: updatedItems,
          orderConfirmation: undefined,
        },
        'CART_READY',
      );
      return response;
    });
  }

  async removeCartItem(telegramUserId: string, guid: string) {
    return this.withUserLock(telegramUserId, async () => {
      await this.requireBhxAccount(telegramUserId);
      this.requireNonEmptyString(guid, 'guid');

      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      const cartItems = this.cartItemReferencesFromContext(session.commerce);
      const item = cartItems.find((candidate) => candidate.guid === guid);
      if (!item) {
        throw new NotFoundException('Cart item was not found in the active cart');
      }

      const cartSnapshot = await this.bhx.removeCartItem(
        this.callContext(telegramUserId),
        {
          data: {
            cartId: this.requireString(session.commerce, 'cartId'),
            guid,
            productId: item.productId,
          },
        },
      );
      const workflowState = transitionCommerceState(
        currentState,
        CommerceEvent.CART_CHANGED,
      );
      await this.saveSession(
        telegramUserId,
        session,
        {
          ...session.commerce,
          workflowState,
          cartItems: cartItems.filter((cartItem) => cartItem.guid !== guid),
          cartSnapshot,
          orderConfirmation: undefined,
        },
        'CART_READY',
      );
      return cartSnapshot;
    });
  }

  async getCart(telegramUserId: string): Promise<BhxCartSnapshot> {
    return this.withUserLock(telegramUserId, async () => {
      await this.requireBhxAccount(telegramUserId);
      const session = await this.loadSession(telegramUserId);
      this.assertLocationReady(session.commerce);
      const cartSnapshot = await this.bhx.getCart(
        this.callContext(telegramUserId),
        this.cartRequest(session.commerce),
      );
      await this.saveSession(telegramUserId, session, {
        ...session.commerce,
        cartSnapshot,
      });
      return cartSnapshot;
    });
  }

  async validateCart(telegramUserId: string) {
    return this.withUserLock(telegramUserId, async () => {
      const account = await this.requireBhxAccount(telegramUserId);
      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      this.assertCartExists(session.commerce);
      const phoneNumber =
        account.phoneNumber ??
        this.requireString(session.commerce, 'profilePhone');
      const response = await this.bhx.validateCart(
        await this.authenticatedCallContext(telegramUserId, phoneNumber),
        this.validationRequest(session.commerce, phoneNumber),
      );
      if (typeof response.MessageValidate !== 'string') {
        throw new BadGatewayException(
          'BHX validateCart response is missing MessageValidate',
        );
      }
      const isValid = response.MessageValidate.trim().length === 0;
      const workflowState = transitionCommerceState(
        currentState,
        isValid ? CommerceEvent.CART_VALIDATED : CommerceEvent.CART_CHANGED,
      );
      await this.saveSession(
        telegramUserId,
        session,
        { ...session.commerce, workflowState },
        isValid ? session.state : 'CART_READY',
      );
      return { isValid, ...response };
    });
  }

  async selectDeliveryMethod(
    telegramUserId: string,
    method: DeliveryMethod,
  ) {
    return this.withUserLock(telegramUserId, async () => {
      await this.requireBhxAccount(telegramUserId);
      if (method !== 0 && method !== 1) {
        throw new BadRequestException('Delivery method must be 0 or 1');
      }

      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      this.assertCartValidated(session.commerce);
      const response = await this.bhx.selectDeliveryMethod(
        this.callContext(telegramUserId),
        {
          data: {
            cartId: this.requireString(session.commerce, 'cartId'),
            method,
            wardId: this.requireNumber(session.commerce, 'wardId'),
          },
        },
      );
      const workflowState = transitionCommerceState(
        currentState,
        CommerceEvent.DELIVERY_METHOD_SELECTED,
      );
      await this.saveSession(telegramUserId, session, {
        ...session.commerce,
        workflowState,
        deliveryMethod: method,
        deliverySlots: [],
        selectedDeliverySlotId: undefined,
        orderConfirmation: undefined,
      });
      return response;
    });
  }

  async getDeliverySlots(telegramUserId: string): Promise<BhxDeliverySlot[]> {
    return this.withUserLock(telegramUserId, async () => {
      await this.requireBhxAccount(telegramUserId);
      const session = await this.loadSession(telegramUserId);
      this.assertState(session.commerce, [
        CommerceState.DELIVERY_METHOD_SELECTED,
        CommerceState.DELIVERY_SLOT_SELECTED,
      ]);
      const cartSnapshot = await this.bhx.getCart(
        this.callContext(telegramUserId),
        this.cartRequest(session.commerce),
      );
      const slots = cartSnapshot.GroupDelivery?.ListDeliveryTimeline;
      if (!slots) {
        throw new BadGatewayException(
          'BHX cart response did not include GroupDelivery.ListDeliveryTimeline',
        );
      }
      await this.saveSession(telegramUserId, session, {
        ...session.commerce,
        cartSnapshot,
        deliverySlots: slots,
      });
      return slots;
    });
  }

  async selectDeliverySlot(telegramUserId: string, timeSelectId: number) {
    return this.withUserLock(telegramUserId, async () => {
      this.requirePositiveInteger(timeSelectId, 'timeSelectId');
      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      this.assertState(session.commerce, [
        CommerceState.DELIVERY_METHOD_SELECTED,
        CommerceState.DELIVERY_SLOT_SELECTED,
      ]);
      const slots = this.deliverySlotsFromContext(session.commerce);
      const slot = slots.find((candidate) => candidate.Id === timeSelectId);
      if (!slot) {
        throw new NotFoundException(
          'Delivery slot was not found in the latest BHX cart response',
        );
      }

      const workflowState = transitionCommerceState(
        currentState,
        CommerceEvent.DELIVERY_SLOT_SELECTED,
      );
      await this.saveSession(telegramUserId, session, {
        ...session.commerce,
        workflowState,
        selectedDeliverySlotId: slot.Id,
        orderConfirmation: undefined,
      });
      return slot;
    });
  }

  async requestOrderConfirmation(telegramUserId: string) {
    return this.withUserLock(telegramUserId, async () => {
      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      this.assertState(session.commerce, [
        CommerceState.DELIVERY_SLOT_SELECTED,
      ]);
      const confirmation: ConfirmationReference = {
        token: randomUUID(),
        expiresAt: new Date(Date.now() + CONFIRMATION_TTL_MS).toISOString(),
      };
      const workflowState = transitionCommerceState(
        currentState,
        CommerceEvent.ORDER_CONFIRMATION_REQUESTED,
      );
      await this.saveSession(telegramUserId, session, {
        ...session.commerce,
        workflowState,
        orderConfirmation: confirmation,
      });

      const total = this.readCartTotal(session.commerce);
      const selectedSlot = this.selectedDeliverySlot(session.commerce);
      return {
        confirmationToken: confirmation.token,
        expiresAt: confirmation.expiresAt,
        total,
        deliverySlot: selectedSlot,
      };
    });
  }

  async confirmAndSubmitOrder(
    telegramUserId: string,
    confirmationToken: string,
  ) {
    return this.withUserLock(telegramUserId, async () => {
      this.requireNonEmptyString(confirmationToken, 'confirmationToken');
      const account = await this.requireBhxAccount(telegramUserId);
      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      this.assertState(session.commerce, [
        CommerceState.AWAITING_ORDER_CONFIRMATION,
      ]);
      const confirmation = this.readConfirmation(
        session.commerce,
        'orderConfirmation',
      );
      if (confirmation.token !== confirmationToken) {
        throw new ConflictException('Confirmation token does not match');
      }
      const expiresAt = Date.parse(confirmation.expiresAt);
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        const workflowState = transitionCommerceState(
          currentState,
          CommerceEvent.ORDER_CONFIRMATION_EXPIRED,
        );
        await this.saveSession(telegramUserId, session, {
          ...session.commerce,
          workflowState,
          orderConfirmation: undefined,
        });
        throw new ConflictException(
          'Confirmation has expired; request a new one',
        );
      }
      this.assertConfirmation(confirmation, confirmationToken);
      const address = this.selectedAddress(session.commerce);
      const profileName = this.requireString(
        session.commerce,
        'profileName',
      );
      const phone = account.phoneNumber ?? this.requireString(
        session.commerce,
        'profilePhone',
      );
      const orderResponse = await this.bhx.submitOrder(
        this.callContext(telegramUserId),
        {
          provinceId: this.requireNumber(session.commerce, 'provinceId'),
          wardId: this.requireNumber(session.commerce, 'wardId'),
          storeId: this.requireNumber(session.commerce, 'storeId'),
          data: {
            CustomerName: profileName,
            CustomerPhone: phone,
            CartId: this.requireString(session.commerce, 'cartId'),
            AddressSubmit: { ShipAddressId: address.addressId },
            PaymentSubmit: { PaymentTypeCustomer: 25 },
            timeSelectId: this.requireNumber(
              session.commerce,
              'selectedDeliverySlotId',
            ),
          },
        },
      );
      if (
        !Number.isSafeInteger(orderResponse.OrderId) ||
        !orderResponse.TokenReview ||
        !orderResponse.CustomerDemand
      ) {
        throw new BadGatewayException(
          'BHX Submit response is missing required order fields',
        );
      }

      const order: OrderReference = {
        orderId: orderResponse.OrderId,
        tokenReview: orderResponse.TokenReview,
        customerDemand: orderResponse.CustomerDemand,
      };
      const workflowState = transitionCommerceState(
        currentState,
        CommerceEvent.ORDER_SUBMITTED,
      );
      await this.saveSession(
        telegramUserId,
        session,
        {
          ...session.commerce,
          workflowState,
          order,
          orderConfirmation: undefined,
          cancellationConfirmation: undefined,
        },
        'ORDER_CREATED',
      );
      return orderResponse;
    });
  }

  async generatePaymentQr(telegramUserId: string) {
    return this.withUserLock(telegramUserId, async () => {
      await this.requireBhxAccount(telegramUserId);
      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      this.assertState(session.commerce, [
        CommerceState.ORDER_CREATED,
        CommerceState.PAYMENT_PENDING,
      ]);
      const order = this.orderReference(session.commerce);
      const wardId = this.requireNumber(session.commerce, 'wardId');
      const qr = await this.bhx.generatePaymentQr(
        this.callContext(telegramUserId),
        {
          crmSaleOrderID: String(order.orderId),
          CustomerDemand: order.customerDemand,
          wardId,
        },
      );
      if (!qr.qrCodeData) {
        throw new BadGatewayException('BHX did not return payment QR data');
      }

      const workflowState =
        currentState === CommerceState.PAYMENT_PENDING
          ? currentState
          : transitionCommerceState(
              currentState,
              CommerceEvent.PAYMENT_QR_GENERATED,
            );
      await this.saveSession(
        telegramUserId,
        session,
        {
          ...session.commerce,
          workflowState,
          paymentQrGeneratedAt: new Date().toISOString(),
        },
        'PAYMENT_PENDING',
      );
      return qr;
    });
  }

  async checkPayment(telegramUserId: string) {
    return this.withUserLock(telegramUserId, async () => {
      await this.requireBhxAccount(telegramUserId);
      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      this.assertState(session.commerce, [CommerceState.PAYMENT_PENDING]);
      const order = this.orderReference(session.commerce);
      const response = await this.bhx.checkPayment(
        this.callContext(telegramUserId),
        {
          crmSaleOrderID: String(order.orderId),
          CustomerDemand: order.customerDemand,
          wardId: this.requireNumber(session.commerce, 'wardId'),
        },
      );
      if (typeof response.isSuccess !== 'boolean') {
        throw new BadGatewayException(
          'BHX CheckStatusPayment response is missing isSuccess',
        );
      }

      if (response.isSuccess) {
        transitionCommerceState(
          currentState,
          CommerceEvent.PAYMENT_SUCCEEDED,
        );
        await this.saveSession(
          telegramUserId,
          session,
          {},
          'COMPLETED',
          true,
        );
      }
      return response;
    });
  }

  async requestCancellationConfirmation(telegramUserId: string) {
    return this.withUserLock(telegramUserId, async () => {
      const session = await this.loadSession(telegramUserId);
      this.assertState(session.commerce, [
        CommerceState.ORDER_CREATED,
        CommerceState.PAYMENT_PENDING,
      ]);
      const confirmation: ConfirmationReference = {
        token: randomUUID(),
        expiresAt: new Date(Date.now() + CONFIRMATION_TTL_MS).toISOString(),
      };
      await this.saveSession(telegramUserId, session, {
        ...session.commerce,
        cancellationConfirmation: confirmation,
      });
      return {
        confirmationToken: confirmation.token,
        expiresAt: confirmation.expiresAt,
      };
    });
  }

  async cancelOrder(telegramUserId: string, confirmationToken: string) {
    return this.withUserLock(telegramUserId, async () => {
      this.requireNonEmptyString(confirmationToken, 'confirmationToken');
      const account = await this.requireBhxAccount(telegramUserId);
      const session = await this.loadSession(telegramUserId);
      const currentState = this.currentState(session.commerce);
      this.assertState(session.commerce, [
        CommerceState.ORDER_CREATED,
        CommerceState.PAYMENT_PENDING,
      ]);
      const confirmation = this.readConfirmation(
        session.commerce,
        'cancellationConfirmation',
      );
      this.assertConfirmation(confirmation, confirmationToken);
      const order = this.orderReference(session.commerce);
      const response = await this.bhx.cancelOrder(
        this.callContext(telegramUserId),
        {
          saleOrderId: order.orderId,
          phoneOrder:
            account.phoneNumber ??
            this.requireString(session.commerce, 'profilePhone'),
          tokenOrder: order.tokenReview,
          demandId: order.customerDemand,
          wardId: this.requireNumber(session.commerce, 'wardId'),
        },
      );
      if (typeof response.isSuccess !== 'boolean') {
        throw new BadGatewayException(
          'BHX CancelOrder response is missing isSuccess',
        );
      }

      if (response.isSuccess) {
        const workflowState = transitionCommerceState(
          currentState,
          CommerceEvent.ORDER_CANCELLED,
        );
        await this.saveSession(
          telegramUserId,
          session,
          { workflowState },
          'IDLE',
        );
      }
      return response;
    });
  }

  private async createAddressFromInput(
    input: PrepareDeliveryLocationInput,
    context: BhxCallContext,
  ): Promise<BhxAddress> {
    const addressInput = this.newAddressInput(input);
    const coordinates = await this.bhx.getLatLngByAddress(
      context,
      addressInput,
    );
    const response = await this.bhx.createDeliveryAddress(
      context,
      {
        ...addressInput,
        districtId: input.districtId ?? 0,
        countryId: '2',
        lat: String(coordinates.lat),
        lng: String(coordinates.lng),
      },
    );
    return {
      ...addressInput,
      districtId: input.districtId ?? 0,
      addressId: response.addressId,
      lat: coordinates.lat,
      lng: coordinates.lng,
    };
  }

  private newAddressInput(
    input: PrepareDeliveryLocationInput,
  ): BhxAddressInput {
    if (
      !input.address ||
      input.provinceId === undefined ||
      input.wardId === undefined
    ) {
      throw new BadRequestException(
        'address, provinceId and wardId are required for a new address',
      );
    }

    return {
      address: input.address,
      provinceId: input.provinceId,
      wardId: input.wardId,
    };
  }

  private findProfileAddress(
    addresses: BhxAddress[],
    addressId: number,
  ): BhxAddress {
    const address = addresses.find(
      (candidate) => candidate.addressId === addressId,
    );
    if (!address) {
      throw new NotFoundException(
        'Selected address was not found in the BHX profile',
      );
    }
    return address;
  }

  private nearestStore(stores: BhxRecommendedStore[]): BhxRecommendedStore {
    const validStores = stores.filter(
      (store) =>
        Number.isSafeInteger(store.StoreId) &&
        Number.isFinite(store.Distance),
    );
    if (validStores.length === 0) {
      throw new NotFoundException(
        'BHX did not recommend a store for the selected address',
      );
    }
    return validStores.reduce((nearest, store) =>
      store.Distance < nearest.Distance ? store : nearest,
    );
  }

  private async requireBhxAccount(telegramUserId: string) {
    const account = await this.prisma.bhxAccount.findUnique({
      where: { telegramUserId },
    });
    if (!account?.customerId) {
      throw new UnauthorizedException(
        'Link and authenticate a BHX account before using commerce',
      );
    }
    return account;
  }

  private async loadSession(telegramUserId: string): Promise<LoadedSession> {
    this.validateTelegramUserId(telegramUserId);
    const session = await this.prisma.conversationSession.upsert({
      where: { telegramUserId },
      create: {
        telegramUserId,
        state: 'IDLE',
        contextJson: {},
      },
      update: {},
    });
    const rootContext = this.record(session.contextJson);
    const commerceValue = rootContext['commerce'];
    const commerce = this.record(commerceValue) as CommerceContext;
    return {
      state: session.state,
      rootContext,
      commerce,
    };
  }

  private async saveSession(
    telegramUserId: string,
    session: LoadedSession,
    commerce: CommerceContext,
    state = session.state,
    clearContext = false,
  ): Promise<void> {
    const rootContext = clearContext
      ? {}
      : { ...session.rootContext, commerce };
    await this.prisma.conversationSession.update({
      where: { telegramUserId },
      data: {
        state,
        contextJson: this.toInputJsonObject(rootContext),
      },
    });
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
    if (value === null) {
      throw new BadRequestException(
        'JSON null values must be nested inside an object or array',
      );
    }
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

  private record(value: unknown): Record<string, unknown> {
    return this.isRecord(value) ? value : {};
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private currentState(context: CommerceContext): CommerceState {
    const state = context.workflowState;
    if (state === undefined) {
      return CommerceState.NOT_STARTED;
    }
    if (!isCommerceState(state)) {
      throw new ConflictException('Stored commerce workflow state is invalid');
    }
    return state;
  }

  private assertState(
    context: CommerceContext,
    allowedStates: CommerceState[],
  ): void {
    const state = this.currentState(context);
    if (!allowedStates.includes(state)) {
      throw new ConflictException(
        `Operation is not allowed from commerce state ${state}`,
      );
    }
  }

  private assertLocationReady(context: CommerceContext): void {
    const state = this.currentState(context);
    if (
      state === CommerceState.NOT_STARTED ||
      state === CommerceState.CANCELLED
    ) {
      throw new ConflictException(
        'Chưa thiết lập địa chỉ/cửa hàng cho cart BHX hiện tại. Dùng /profile rồi /location <address_id> <old_store_id>; cần chạy lại sau mỗi /verify.',
      );
    }
    this.assertState(context, [
      CommerceState.LOCATION_READY,
      CommerceState.CART_READY,
      CommerceState.CART_VALIDATED,
      CommerceState.DELIVERY_METHOD_SELECTED,
      CommerceState.DELIVERY_SLOT_SELECTED,
      CommerceState.AWAITING_ORDER_CONFIRMATION,
    ]);
    this.requireString(context, 'cartId');
    this.requireNumber(context, 'provinceId');
    this.requireNumber(context, 'wardId');
    this.requireNumber(context, 'storeId');
  }

  private assertCartExists(context: CommerceContext): void {
    this.assertState(context, [
      CommerceState.CART_READY,
      CommerceState.CART_VALIDATED,
      CommerceState.DELIVERY_METHOD_SELECTED,
      CommerceState.DELIVERY_SLOT_SELECTED,
      CommerceState.AWAITING_ORDER_CONFIRMATION,
    ]);
    this.requireString(context, 'cartId');
  }

  private assertCartValidated(context: CommerceContext): void {
    this.assertState(context, [
      CommerceState.CART_VALIDATED,
      CommerceState.DELIVERY_METHOD_SELECTED,
      CommerceState.DELIVERY_SLOT_SELECTED,
    ]);
    this.assertCartExists(context);
  }

  private findSearchedProduct(
    context: CommerceContext,
    productId: number,
  ): BhxProduct {
    const products = context.lastProductSearch;
    if (!Array.isArray(products)) {
      throw new ConflictException(
        'Search for a product before adding it to the cart',
      );
    }
    const product = products.find(
      (candidate) =>
        this.isRecord(candidate) &&
        candidate['productId'] === productId &&
        Number.isSafeInteger(candidate['productType']) &&
        Number.isSafeInteger(candidate['scenario']),
    );
    if (!product || !this.isRecord(product)) {
      throw new NotFoundException(
        'Product was not found in the latest BHX search results',
      );
    }
    return {
      productId,
      name: this.requireString(product, 'name'),
      productType: this.requireNumber(product, 'productType'),
      scenario: this.requireNumber(product, 'scenario'),
      price: this.requireNumber(product, 'price'),
    };
  }

  private cartItemReferences(snapshot: BhxCartSnapshot): CartItemReference[] {
    const lines =
      snapshot.Cart?.ListCartItemBuy ??
      snapshot.GroupSOStep2InCart?.ListCartItemBuy ??
      [];
    return lines.map((line) => {
      if (
        !line.GuildId ||
        !Number.isSafeInteger(line.Id) ||
        !Number.isSafeInteger(line.QuantityInCart)
      ) {
        throw new BadGatewayException(
          'BHX cart response is missing valid item identifiers or quantity',
        );
      }
      return {
        guid: line.GuildId,
        productId: line.Id,
        quantity: line.QuantityInCart,
      };
    });
  }

  private cartItemReferencesFromContext(
    context: CommerceContext,
  ): CartItemReference[] {
    const stored = context.cartItems;
    if (stored === undefined) {
      return [];
    }
    if (!Array.isArray(stored)) {
      throw new ConflictException('Stored cart items have an invalid format');
    }
    return stored.map((item) => {
      if (
        !this.isRecord(item) ||
        typeof item['guid'] !== 'string' ||
        !Number.isSafeInteger(item['productId']) ||
        !Number.isSafeInteger(item['quantity'])
      ) {
        throw new ConflictException('Stored cart item has an invalid format');
      }
      return {
        guid: item['guid'],
        productId: this.requireNumber(item, 'productId'),
        quantity: this.requireNumber(item, 'quantity'),
      };
    });
  }

  private deliverySlotsFromContext(
    context: CommerceContext,
  ): BhxDeliverySlot[] {
    const stored = context.deliverySlots;
    if (!Array.isArray(stored)) {
      throw new ConflictException(
        'Fetch delivery slots from BHX before selecting one',
      );
    }
    return stored.map((value) => {
      if (
        !this.isRecord(value) ||
        typeof value['Id'] !== 'number' ||
        !Number.isSafeInteger(value['Id']) ||
        typeof value['Text'] !== 'string' ||
        typeof value['ShippingCost'] !== 'number' ||
        !Number.isFinite(value['ShippingCost']) ||
        typeof value['DeliveryTypeValue'] !== 'string'
      ) {
        throw new BadGatewayException(
          'BHX returned a delivery slot with an invalid shape',
        );
      }
      return {
        Id: this.requireNumber(value, 'Id'),
        Text: value['Text'],
        ShippingCost: this.requireNumber(value, 'ShippingCost'),
        DeliveryTypeValue: value['DeliveryTypeValue'],
      };
    });
  }

  private cartRequest(context: CommerceContext) {
    return {
      provinceId: this.requireNumber(context, 'provinceId'),
      wardId: this.requireNumber(context, 'wardId'),
      storeId: this.requireNumber(context, 'storeId'),
      data: { cartId: this.requireString(context, 'cartId') },
    };
  }

  private validationRequest(context: CommerceContext, phoneNumber: string) {
    const wardId = this.requireNumber(context, 'wardId');
    return {
      provinceId: this.requireNumber(context, 'provinceId'),
      wardId,
      districtId: this.readOptionalNumber(context, 'districtId') ?? 0,
      storeId: this.requireNumber(context, 'storeId'),
      token: '',
      us: phoneNumber,
      data: {
        cartId: this.requireString(context, 'cartId'),
        wardId,
      },
    };
  }

  private selectedAddress(context: CommerceContext): BhxAddress {
    const address = context.address;
    if (
      !this.isRecord(address) ||
      typeof address['addressId'] !== 'number' ||
      !Number.isSafeInteger(address['addressId']) ||
      typeof address['address'] !== 'string' ||
      typeof address['provinceId'] !== 'number' ||
      !Number.isSafeInteger(address['provinceId']) ||
      typeof address['wardId'] !== 'number' ||
      !Number.isSafeInteger(address['wardId'])
    ) {
      throw new ConflictException(
        'Select or create a delivery address before checkout',
      );
    }
    return {
      addressId: this.requireNumber(address, 'addressId'),
      address: this.requireString(address, 'address'),
      provinceId: this.requireNumber(address, 'provinceId'),
      wardId: this.requireNumber(address, 'wardId'),
      districtId: this.readOptionalNumber(address, 'districtId'),
      lat: this.requireLocationValue(address, 'lat'),
      lng: this.requireLocationValue(address, 'lng'),
      provinceName: this.readOptionalString(address, 'provinceName'),
      wardName: this.readOptionalString(address, 'wardName'),
    };
  }

  private selectedDeliverySlot(context: CommerceContext): BhxDeliverySlot {
    const slotId = this.requireNumber(context, 'selectedDeliverySlotId');
    const slot = this.deliverySlotsFromContext(context).find(
      (candidate) => candidate.Id === slotId,
    );
    if (!slot) {
      throw new ConflictException(
        'Selected delivery slot is not in the current slot list',
      );
    }
    return slot;
  }

  private readCartTotal(context: CommerceContext): number | undefined {
    const snapshot = context.cartSnapshot;
    if (!this.isRecord(snapshot) || !this.isRecord(snapshot['CartTotal'])) {
      return undefined;
    }
    const total = snapshot['CartTotal']['SumTotal'] ??
      snapshot['CartTotal']['Total'];
    return typeof total === 'number' && Number.isFinite(total)
      ? total
      : undefined;
  }

  private orderReference(context: CommerceContext): OrderReference {
    const order = context.order;
    if (
      !this.isRecord(order) ||
      !Number.isSafeInteger(order['orderId']) ||
      typeof order['tokenReview'] !== 'string' ||
      typeof order['customerDemand'] !== 'string'
    ) {
      throw new ConflictException('No valid order exists in the current session');
    }
    return {
      orderId: this.requireNumber(order, 'orderId'),
      tokenReview: order['tokenReview'],
      customerDemand: order['customerDemand'],
    };
  }

  private readConfirmation(
    context: CommerceContext,
    key: 'orderConfirmation' | 'cancellationConfirmation',
  ): ConfirmationReference {
    const confirmation = context[key];
    if (
      !this.isRecord(confirmation) ||
      typeof confirmation['token'] !== 'string' ||
      typeof confirmation['expiresAt'] !== 'string'
    ) {
      throw new ConflictException('A current confirmation is required');
    }
    return {
      token: confirmation['token'],
      expiresAt: confirmation['expiresAt'],
    };
  }

  private assertConfirmation(
    confirmation: ConfirmationReference,
    providedToken: string,
  ): void {
    if (confirmation.token !== providedToken) {
      throw new ConflictException('Confirmation token does not match');
    }
    const expiresAt = Date.parse(confirmation.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      throw new ConflictException('Confirmation has expired; request a new one');
    }
  }

  private requireString(context: Record<string, unknown>, key: string): string {
    const value = context[key];
    if (typeof value !== 'string' || value.length === 0) {
      throw new ConflictException(`Commerce context is missing ${key}`);
    }
    return value;
  }

  private requireNumber(context: Record<string, unknown>, key: string): number {
    const value = context[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new ConflictException(`Commerce context is missing valid ${key}`);
    }
    return value;
  }

  private readOptionalNumber(
    context: Record<string, unknown>,
    key: string,
  ): number | undefined {
    const value = context[key];
    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : undefined;
  }

  private readOptionalString(
    context: Record<string, unknown>,
    key: string,
  ): string | undefined {
    const value = context[key];
    return typeof value === 'string' ? value : undefined;
  }

  private requireLocationValue(
    context: Record<string, unknown>,
    key: string,
  ): string | number {
    const value = context[key];
    if (
      (typeof value !== 'string' && typeof value !== 'number') ||
      (typeof value === 'number' && !Number.isFinite(value)) ||
      (typeof value === 'string' && value.length === 0)
    ) {
      throw new ConflictException(`Commerce context is missing valid ${key}`);
    }
    return value;
  }

  private requirePositiveInteger(value: number, name: string): void {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new BadRequestException(`${name} must be a positive integer`);
    }
  }

  private requireNonNegativeInteger(value: number, name: string): void {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new BadRequestException(`${name} must be a non-negative integer`);
    }
  }

  private requireNonEmptyString(value: string, name: string): void {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new BadRequestException(`${name} must not be empty`);
    }
  }

  private toCoordinate(value: string | number, name: string): number {
    const coordinate = Number(value);
    if (!Number.isFinite(coordinate)) {
      throw new BadGatewayException(`BHX returned an invalid ${name}`);
    }
    return coordinate;
  }

  private validateTelegramUserId(telegramUserId: string): void {
    if (!/^\d{1,32}$/.test(telegramUserId)) {
      throw new BadRequestException('telegramUserId must be a numeric Telegram ID');
    }
  }

  private callContext(telegramUserId: string): BhxCallContext {
    return { telegramUserId };
  }

  private async authenticatedCallContext(
    telegramUserId: string,
    phoneNumber: string | null,
  ): Promise<BhxCallContext> {
    if (!phoneNumber) {
      throw new ConflictException(
        'BHX phone number is required for commerce requests',
      );
    }
    return {
      ...this.callContext(telegramUserId),
      ...(await this.auth.getAuthenticatedContext(telegramUserId)),
      phoneNumber,
    };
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
