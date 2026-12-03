const assert = require('node:assert/strict');
const test = require('node:test');
const { ConflictException } = require('@nestjs/common');
const {
  CommerceEvent,
  CommerceState,
  transitionCommerceState,
} = require('../dist/modules/commerce/commerce-state-machine');
const {
  CommerceWorkflowService,
} = require('../dist/modules/commerce/commerce-workflow.service');

test('commerce workflow permits checkout after delivery slot selection', () => {
  const state = transitionCommerceState(
    CommerceState.DELIVERY_SLOT_SELECTED,
    CommerceEvent.ORDER_CONFIRMATION_REQUESTED,
  );

  assert.equal(state, CommerceState.AWAITING_ORDER_CONFIRMATION);
  assert.equal(
    transitionCommerceState(state, CommerceEvent.ORDER_SUBMITTED),
    CommerceState.ORDER_CREATED,
  );
});

test('expired order confirmation returns workflow to delivery slot selection', () => {
  assert.equal(
    transitionCommerceState(
      CommerceState.AWAITING_ORDER_CONFIRMATION,
      CommerceEvent.ORDER_CONFIRMATION_EXPIRED,
    ),
    CommerceState.DELIVERY_SLOT_SELECTED,
  );
});

test('delivery location setup uses the authenticated bhxcid cookie as cartId', async () => {
  let savedContext;
  let recommendedStoreInput;
  let locationInput;
  const prisma = {
    bhxAccount: {
      findUnique: async () => ({
        customerId: 'customer-123',
        phoneNumber: '0900000000',
      }),
    },
    conversationSession: {
      upsert: async () => ({ state: 'IDLE', contextJson: {} }),
      update: async ({ data }) => {
        savedContext = data.contextJson;
      },
    },
  };
  const auth = {
    getAuthenticatedContext: async () => ({
      accessToken: 'test-access-token',
      customerId: 'customer-123',
      deviceId: 'device-123',
      cartId: 'cart-id-from-bhxcid',
    }),
  };
  const bhx = {
    getFullProfile: async (context) => {
      assert.equal(context.cartId, 'cart-id-from-bhxcid');
      return {
        fullName: 'Test Customer',
        phoneNumber: '0900000000',
        addressReceiver: [
          {
            addressId: 42,
            address: 'Test address',
            provinceId: 1020,
            wardId: 101463,
            lat: '10.123',
            lng: '106.456',
          },
        ],
      };
    },
    getRecommendedStores: async (_context, input) => {
      recommendedStoreInput = input;
      return [{ StoreId: 14493, StoreName: 'Test store', Distance: 1 }];
    },
    setCartByLocation: async (_context, input) => {
      locationInput = input;
      return { CartId: 'cart-id-from-bhxcid', Cart: { ListCartItemBuy: [] } };
    },
  };
  const service = new CommerceWorkflowService(prisma, auth, bhx);

  await service.prepareDeliveryLocation('12345', {
    oldStoreId: 14493,
    existingAddressId: 42,
  });

  assert.equal(recommendedStoreInput.cartId, 'cart-id-from-bhxcid');
  assert.equal(locationInput.data.cartId, 'cart-id-from-bhxcid');
  assert.equal(savedContext.commerce.cartId, 'cart-id-from-bhxcid');
});

test('delivery location setup rejects a missing bhxcid cookie instead of accepting an unknown cartId', async () => {
  const prisma = {
    bhxAccount: {
      findUnique: async () => ({ customerId: 'customer-123' }),
    },
    conversationSession: {
      upsert: async () => ({ state: 'IDLE', contextJson: {} }),
      update: async () => {},
    },
  };
  const auth = {
    getAuthenticatedContext: async () => ({
      accessToken: 'test-access-token',
      customerId: 'customer-123',
      deviceId: 'device-123',
    }),
  };
  const service = new CommerceWorkflowService(prisma, auth, {});

  await assert.rejects(
    service.prepareDeliveryLocation('12345', { oldStoreId: 14493 }),
    /bhxcid cart cookie is unavailable/,
  );
});

test('product search explains that location must be prepared for the current BHX cart', async () => {
  const prisma = {
    bhxAccount: {
      findUnique: async () => ({ customerId: 'customer-123' }),
    },
    conversationSession: {
      upsert: async () => ({
        state: 'IDLE',
        contextJson: {
          commerce: { workflowState: CommerceState.NOT_STARTED },
        },
      }),
    },
  };
  const service = new CommerceWorkflowService(prisma, {}, {});

  await assert.rejects(
    service.searchProducts('12345', 'trứng gà'),
    /Chưa thiết lập địa chỉ\/cửa hàng.*\/profile.*\/location.*sau mỗi \/verify/,
  );
});

test('new BHX session clears unsubmitted cart state while preserving other conversation context', async () => {
  let updatedContext;
  const prisma = {
    conversationSession: {
      upsert: async () => ({
        state: 'IDLE',
        contextJson: {
          mealPlan: { selected: ['meal-1'] },
          commerce: {
            workflowState: CommerceState.CART_READY,
            cartId: 'old-cart-id',
            cartItems: [{ guid: 'old-line-id', productId: 123, quantity: 2 }],
          },
        },
      }),
      update: async ({ data }) => {
        updatedContext = data.contextJson;
      },
    },
  };
  const service = new CommerceWorkflowService(prisma, {}, {});

  await service.resetForNewBhxSession('12345');

  assert.deepEqual(updatedContext, {
    mealPlan: { selected: ['meal-1'] },
    commerce: { workflowState: CommerceState.NOT_STARTED },
  });
});

test('new BHX session preserves payment-pending order context', async () => {
  const originalCommerce = {
    workflowState: CommerceState.PAYMENT_PENDING,
    cartId: 'old-cart-id',
    order: { orderId: 12345 },
  };
  let updateCalls = 0;
  const prisma = {
    conversationSession: {
      upsert: async () => ({
        state: 'PAYMENT_PENDING',
        contextJson: { commerce: originalCommerce },
      }),
      update: async () => {
        updateCalls += 1;
      },
    },
  };
  const service = new CommerceWorkflowService(prisma, {}, {});

  await service.resetForNewBhxSession('12345');

  assert.equal(updateCalls, 0);
});

test('commerce workflow rejects order submission before confirmation', () => {
  assert.throws(
    () =>
      transitionCommerceState(
        CommerceState.DELIVERY_SLOT_SELECTED,
        CommerceEvent.ORDER_SUBMITTED,
      ),
    ConflictException,
  );
});

test('expired order confirmation is cleared and the session can retry', async () => {
  let updatedContext;
  const prisma = {
    bhxAccount: {
      findUnique: async () => ({ customerId: 123, phoneNumber: '0123456789' }),
    },
    conversationSession: {
      upsert: async () => ({
        state: 'IDLE',
        contextJson: {
          mealPlan: { preserved: true },
          commerce: {
            workflowState: CommerceState.AWAITING_ORDER_CONFIRMATION,
            orderConfirmation: {
              token: 'expired-token',
              expiresAt: '2000-01-01T00:00:00.000Z',
            },
          },
        },
      }),
      update: async ({ data }) => {
        updatedContext = data.contextJson;
      },
    },
  };
  const service = new CommerceWorkflowService(prisma, {});

  await assert.rejects(
    service.confirmAndSubmitOrder('12345', 'expired-token'),
    /Confirmation has expired/,
  );
  assert.equal(
    updatedContext.commerce.workflowState,
    CommerceState.DELIVERY_SLOT_SELECTED,
  );
  assert.equal(updatedContext.commerce.orderConfirmation, undefined);
  assert.deepEqual(updatedContext.mealPlan, { preserved: true });
});
