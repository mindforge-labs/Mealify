const assert = require('node:assert');
const { test } = require('node:test');
const fs = require('node:fs');

const { BhxMockCommerceAdapter } = require('../dist/modules/bhx/bhx-mock-commerce.adapter.js');

class FakeConfig {
  constructor(values) { this.values = values; }
  get(key) { return this.values[key]; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('mock payment flow: submit order → QR PNG → auto-paid after delay', async (t) => {
  const adapter = new BhxMockCommerceAdapter(new FakeConfig({
    BHX_MOCK_PAYMENT: 'true',
    BHX_MOCK_BANK_BIN: '970422',
    BHX_MOCK_BANK_ACCOUNT: '0987654321',
    BHX_MOCK_PAYMENT_AMOUNT: '100000',
  }));

  const submitInput = {
    provinceId: 202,
    wardId: 14928,
    storeId: 5518,
    data: {
      CustomerGender: 1,
      CustomerName: 'Test User',
      CustomerPhone: '0900000000',
      IsCallOthers: false,
      OthersGenderCall: 1,
      OthersPhone: '',
      OthersName: '',
      CartId: 'test-cart',
      AddressSubmit: {
        ShipAddressId: 1,
        ShipAddress: '1 Test St',
        ShipDistrict: 1,
        ShipDistrictName: '',
        ShipProvince: 202,
        ShipProvinceName: '',
        ShipWard: 14928,
        ShipWardName: '',
        IsApartment: false,
        Lat: 10.7,
        Long: 106.7,
      },
      Note: '',
      IsGetBill: false,
      PaymentSubmit: { PaymentTypeCustomer: 25 },
      IsUseDebt: false,
      IsUseLoyalty: false,
      Environment: 1,
      lastUpdated: '',
      wardId: 14928,
    },
  };

  const order = await adapter.submitOrder({ telegramUserId: '1' }, submitInput);
  assert.ok(Number.isSafeInteger(order.OrderId));
  assert.ok(order.OrderId > 0);
  assert.ok(order.TokenReview.length > 0);
  assert.ok(order.CustomerDemand.length > 0);

  const qr = await adapter.generatePaymentQr(
    { telegramUserId: '1' },
    { crmSaleOrderID: String(order.OrderId), CustomerDemand: order.CustomerDemand, wardId: 14928 },
  );
  assert.ok(qr.bankName.length > 0);
  assert.ok(qr.bankAccount.length > 0);
  assert.ok(qr.syntax === `BHX${order.OrderId}`);
  assert.ok(qr.qrCodeData.length > 0);

  // Must decode to a real PNG
  const png = Buffer.from(qr.qrCodeData, 'base64');
  assert.ok(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'QR data must be a PNG');
  fs.writeFileSync('test-mock-qr.png', png);

  // Not paid immediately
  const early = await adapter.checkPayment(
    { telegramUserId: '1' },
    { crmSaleOrderID: String(order.OrderId), CustomerDemand: order.CustomerDemand, wardId: 14928 },
  );
  assert.equal(early.isSuccess, false);

  // Paid after the simulated delay (10s) — wait slightly longer
  await sleep(10500);
  const late = await adapter.checkPayment(
    { telegramUserId: '1' },
    { crmSaleOrderID: String(order.OrderId), CustomerDemand: order.CustomerDemand, wardId: 14928 },
  );
  assert.equal(late.isSuccess, true);
  assert.equal(late.code, 0);

  // Cancel order succeeds
  const cancel = await adapter.cancelOrder(
    { telegramUserId: '1' },
    { saleOrderId: order.OrderId, phoneOrder: '0900000000', tokenOrder: order.TokenReview, demandId: order.CustomerDemand, wardId: 14928 },
  );
  assert.equal(cancel.isSuccess, true);

  // After cancel, payment no longer reported
  const post = await adapter.checkPayment(
    { telegramUserId: '1' },
    { crmSaleOrderID: String(order.OrderId), CustomerDemand: order.CustomerDemand, wardId: 14928 },
  );
  assert.equal(post.isSuccess, false);
});
