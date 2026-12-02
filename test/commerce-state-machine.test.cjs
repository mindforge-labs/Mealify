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
