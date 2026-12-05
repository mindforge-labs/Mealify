import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import * as QRCode from 'qrcode';
import {
  BhxCallContext,
  CancelOrderRequest,
  CancelOrderResponse,
  CheckPaymentRequest,
  CheckPaymentResponse,
  GeneratePaymentQrRequest,
  PaymentQrResponse,
  SubmitOrderRequest,
  SubmitOrderResponse,
} from './bhx-commerce.contract';
import { BhxCommerceHttpAdapter } from './bhx-commerce-http.adapter';

/** Simulated "user has paid" delay after the QR was generated. */
const MOCK_PAYMENT_DELAY_MS = 10_000;

interface MockOrder {
  orderId: number;
  createdAt: number;
  qrGeneratedAt?: number;
  cancelled: boolean;
}

/**
 * Demo-only adapter that mocks the BHX payment flow:
 *   submitOrder → generatePaymentQr → checkPayment → cancelOrder
 * Everything else (search, cart, delivery, profile…) still hits the
 * real BHX API via the inherited BhxCommerceHttpAdapter.
 *
 * Enable with BHX_MOCK_PAYMENT=true in the environment.
 */
@Injectable()
export class BhxMockCommerceAdapter extends BhxCommerceHttpAdapter {
  private readonly mockLogger = new Logger(BhxMockCommerceAdapter.name);
  /** crmSaleOrderID (order id as string) → mock order */
  private readonly orders = new Map<string, MockOrder>();
  private mockOrderIdSeq = 900000;
  private readonly mockConfig: ConfigService;

  constructor(config: ConfigService) {
    super(config);
    this.mockConfig = config;
  }

  override async submitOrder(
    _context: BhxCallContext,
    input: SubmitOrderRequest,
  ): Promise<SubmitOrderResponse> {
    const orderId = ++this.mockOrderIdSeq;
    const customerDemand = randomUUID();
    this.orders.set(String(orderId), {
      orderId,
      createdAt: Date.now(),
      cancelled: false,
    });

    this.mockLogger.log(
      `MOCK submitOrder: created mock order ${orderId} for cart ${input.data.CartId} (customer ${input.data.CustomerName} / ${input.data.CustomerPhone})`,
    );

    return {
      OrderId: orderId,
      TokenReview: randomUUID(),
      CustomerDemand: customerDemand,
    };
  }

  override async generatePaymentQr(
    _context: BhxCallContext,
    input: GeneratePaymentQrRequest,
  ): Promise<PaymentQrResponse> {
    let order = this.orders.get(input.crmSaleOrderID);
    if (!order || order.cancelled) {
      order = {
        orderId: Number(input.crmSaleOrderID) || 0,
        createdAt: Date.now(),
        cancelled: false,
      };
      this.orders.set(input.crmSaleOrderID, order);
    }

    const bankName =
      this.mockConfig.get<string>('BHX_MOCK_BANK_NAME')?.trim() ||
      'Ngân hàng Quân đội (MB Bank) — MOCK';
    const bankBin =
      this.mockConfig.get<string>('BHX_MOCK_BANK_BIN')?.trim() || '970422';
    const bankAccount =
      this.mockConfig.get<string>('BHX_MOCK_BANK_ACCOUNT')?.trim() ||
      '0987654321';
    const amount = this.readMockAmount();
    const syntax = `BHX${input.crmSaleOrderID}`;

    // Build an EMVCo VietQR-compatible transfer payload and render it as PNG.
    const payload = this.buildVietQrPayload(
      bankBin,
      bankAccount,
      amount,
      syntax,
    );
    const pngBuffer = await QRCode.toBuffer(payload, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 512,
      type: 'png',
    });

    order.qrGeneratedAt = Date.now();
    this.mockLogger.log(
      `MOCK generatePaymentQr: order ${input.crmSaleOrderID} QR generated (amount ${amount}đ). Payment will auto-succeed after ${MOCK_PAYMENT_DELAY_MS / 1000}s.`,
    );

    return {
      bankName,
      bankAccount,
      syntax,
      qrCodeData: pngBuffer.toString('base64'),
    };
  }

  override async checkPayment(
    _context: BhxCallContext,
    input: CheckPaymentRequest,
  ): Promise<CheckPaymentResponse> {
    const order = this.orders.get(input.crmSaleOrderID);
    const paid =
      !!order &&
      !order.cancelled &&
      !!order.qrGeneratedAt &&
      Date.now() - order.qrGeneratedAt >= MOCK_PAYMENT_DELAY_MS;

    this.mockLogger.log(
      `MOCK checkPayment: order ${input.crmSaleOrderID} → ${paid ? 'PAID' : 'pending'}`,
    );
    return { code: paid ? 0 : 1, isSuccess: paid };
  }

  override async cancelOrder(
    _context: BhxCallContext,
    input: CancelOrderRequest,
  ): Promise<CancelOrderResponse> {
    const order = this.orders.get(String(input.saleOrderId));
    if (order) {
      order.cancelled = true;
    }
    this.mockLogger.log(`MOCK cancelOrder: order ${input.saleOrderId} cancelled`);
    return { isSuccess: true };
  }

  private readMockAmount(): number {
    const raw = this.mockConfig.get<string>('BHX_MOCK_PAYMENT_AMOUNT');
    const parsed = raw ? Number(raw) : NaN;
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 100_000;
  }

  // ── VietQR EMVCo payload ──────────────────────────────────────────────────

  /**
   * Build an EMVCo QR payload compatible with VietQR:
   * Point of Initiation (static=01, dynamic=12) + Merchant Account
   * Information (GUID A000000727: beneficiary org + merchant category) +
   * currency 704 + amount + country VN + additional data (syntax) + CRC16.
   */
  private buildVietQrPayload(
    bankBin: string,
    bankAccount: string,
    amount: number,
    syntax: string,
  ): string {
    const merchantAccount = this.tlv('00', 'A000000727') +
      this.tlv('01', this.tlv('00', bankBin) + this.tlv('01', bankAccount)) +
      this.tlv('02', 'QRIBFTTA');

    const body =
      this.tlv('00', '01') +
      this.tlv('01', '12') +
      this.tlv('38', merchantAccount) +
      this.tlv('53', '704') +
      (amount > 0 ? this.tlv('54', String(amount)) : '') +
      this.tlv('58', 'VN') +
      this.tlv('62', this.tlv('08', syntax));

    const withCrcId = `${body}6304`;
    const crc = this.crc16(withCrcId);
    return `${withCrcId}${crc}`;
  }

  private tlv(id: string, value: string): string {
    return `${id}${String(value.length).padStart(2, '0')}${value}`;
  }

  /** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) — required by EMVCo. */
  private crc16(input: string): string {
    let crc = 0xffff;
    for (const byte of Buffer.from(input, 'utf8')) {
      crc ^= byte << 8;
      for (let bit = 0; bit < 8; bit += 1) {
        crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
      }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }
}
