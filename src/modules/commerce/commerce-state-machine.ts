import { ConflictException } from '@nestjs/common';

export enum CommerceState {
  NOT_STARTED = 'NOT_STARTED',
  LOCATION_READY = 'LOCATION_READY',
  CART_READY = 'CART_READY',
  CART_VALIDATED = 'CART_VALIDATED',
  DELIVERY_METHOD_SELECTED = 'DELIVERY_METHOD_SELECTED',
  DELIVERY_SLOT_SELECTED = 'DELIVERY_SLOT_SELECTED',
  AWAITING_ORDER_CONFIRMATION = 'AWAITING_ORDER_CONFIRMATION',
  ORDER_CREATED = 'ORDER_CREATED',
  PAYMENT_PENDING = 'PAYMENT_PENDING',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum CommerceEvent {
  LOCATION_PREPARED = 'LOCATION_PREPARED',
  CART_CHANGED = 'CART_CHANGED',
  CART_VALIDATED = 'CART_VALIDATED',
  DELIVERY_METHOD_SELECTED = 'DELIVERY_METHOD_SELECTED',
  DELIVERY_SLOT_SELECTED = 'DELIVERY_SLOT_SELECTED',
  ORDER_CONFIRMATION_REQUESTED = 'ORDER_CONFIRMATION_REQUESTED',
  ORDER_CONFIRMATION_EXPIRED = 'ORDER_CONFIRMATION_EXPIRED',
  ORDER_SUBMITTED = 'ORDER_SUBMITTED',
  PAYMENT_QR_GENERATED = 'PAYMENT_QR_GENERATED',
  PAYMENT_SUCCEEDED = 'PAYMENT_SUCCEEDED',
  ORDER_CANCELLED = 'ORDER_CANCELLED',
}

const transitions: Record<
  CommerceState,
  Partial<Record<CommerceEvent, CommerceState>>
> = {
  [CommerceState.NOT_STARTED]: {
    [CommerceEvent.LOCATION_PREPARED]: CommerceState.LOCATION_READY,
  },
  [CommerceState.LOCATION_READY]: {
    [CommerceEvent.LOCATION_PREPARED]: CommerceState.LOCATION_READY,
    [CommerceEvent.CART_CHANGED]: CommerceState.CART_READY,
  },
  [CommerceState.CART_READY]: {
    [CommerceEvent.CART_CHANGED]: CommerceState.CART_READY,
    [CommerceEvent.CART_VALIDATED]: CommerceState.CART_VALIDATED,
  },
  [CommerceState.CART_VALIDATED]: {
    [CommerceEvent.CART_CHANGED]: CommerceState.CART_READY,
    [CommerceEvent.CART_VALIDATED]: CommerceState.CART_VALIDATED,
    [CommerceEvent.DELIVERY_METHOD_SELECTED]:
      CommerceState.DELIVERY_METHOD_SELECTED,
  },
  [CommerceState.DELIVERY_METHOD_SELECTED]: {
    [CommerceEvent.CART_CHANGED]: CommerceState.CART_READY,
    [CommerceEvent.CART_VALIDATED]: CommerceState.CART_VALIDATED,
    [CommerceEvent.DELIVERY_METHOD_SELECTED]:
      CommerceState.DELIVERY_METHOD_SELECTED,
    [CommerceEvent.DELIVERY_SLOT_SELECTED]:
      CommerceState.DELIVERY_SLOT_SELECTED,
  },
  [CommerceState.DELIVERY_SLOT_SELECTED]: {
    [CommerceEvent.CART_CHANGED]: CommerceState.CART_READY,
    [CommerceEvent.CART_VALIDATED]: CommerceState.CART_VALIDATED,
    [CommerceEvent.DELIVERY_METHOD_SELECTED]:
      CommerceState.DELIVERY_METHOD_SELECTED,
    [CommerceEvent.DELIVERY_SLOT_SELECTED]:
      CommerceState.DELIVERY_SLOT_SELECTED,
    [CommerceEvent.ORDER_CONFIRMATION_REQUESTED]:
      CommerceState.AWAITING_ORDER_CONFIRMATION,
  },
  [CommerceState.AWAITING_ORDER_CONFIRMATION]: {
    [CommerceEvent.CART_CHANGED]: CommerceState.CART_READY,
    [CommerceEvent.ORDER_CONFIRMATION_EXPIRED]:
      CommerceState.DELIVERY_SLOT_SELECTED,
    [CommerceEvent.ORDER_SUBMITTED]: CommerceState.ORDER_CREATED,
  },
  [CommerceState.ORDER_CREATED]: {
    [CommerceEvent.PAYMENT_QR_GENERATED]: CommerceState.PAYMENT_PENDING,
    [CommerceEvent.ORDER_CANCELLED]: CommerceState.CANCELLED,
  },
  [CommerceState.PAYMENT_PENDING]: {
    [CommerceEvent.PAYMENT_QR_GENERATED]: CommerceState.PAYMENT_PENDING,
    [CommerceEvent.PAYMENT_SUCCEEDED]: CommerceState.COMPLETED,
    [CommerceEvent.ORDER_CANCELLED]: CommerceState.CANCELLED,
  },
  [CommerceState.COMPLETED]: {},
  [CommerceState.CANCELLED]: {
    [CommerceEvent.LOCATION_PREPARED]: CommerceState.LOCATION_READY,
  },
};

export function isCommerceState(value: unknown): value is CommerceState {
  return (
    typeof value === 'string' &&
    Object.values(CommerceState).some((state) => state === value)
  );
}

export function transitionCommerceState(
  currentState: CommerceState,
  event: CommerceEvent,
): CommerceState {
  const nextState = transitions[currentState][event];

  if (!nextState) {
    throw new ConflictException(
      `Commerce event ${event} is not allowed from state ${currentState}`,
    );
  }

  return nextState;
}
