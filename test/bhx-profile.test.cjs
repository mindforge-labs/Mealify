const assert = require('node:assert/strict');
const test = require('node:test');
const {
  BhxCommerceHttpAdapter,
} = require('../dist/modules/bhx/bhx-commerce-http.adapter');

function createAdapter() {
  return new BhxCommerceHttpAdapter({
    get: (name) =>
      name === 'BHX_X_API_KEY'
        ? 'test-api-key'
        : 'https://api.bachhoaxanh.com',
  });
}

const profile = {
  fullName: 'Test Customer',
  phoneNumber: '0900000000',
  addressReceiver: [
    {
      addressId: 123,
      address: 'Test address',
      provinceId: 10,
      wardId: 20,
      provinceName: 'Test province',
      wardName: 'Test ward',
      lat: '10.123',
      lng: '106.456',
    },
  ],
};

test('full-profile request uses the authenticated context and maps contract address fields', async () => {
  const adapter = createAdapter();
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    assert.equal(
      new URL(url).pathname,
      '/gw/bhx-api-identity/api/v1/profile/full-profile',
    );
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.authorization, 'Bearer test-access-token');
    assert.equal(options.headers['customer-id'], 'customer-123');
    assert.equal(options.headers.deviceid, 'stable-device-id');
    assert.equal(options.headers.xapikey, 'test-api-key');
    assert.equal(options.headers.cookie, undefined);
    return new Response(JSON.stringify(profile), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  try {
    assert.deepEqual(
      await adapter.getFullProfile({
        telegramUserId: '123456',
        accessToken: 'test-access-token',
        customerId: 'customer-123',
        deviceId: 'stable-device-id',
      }),
      profile,
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('full-profile request accepts a success envelope and rejects contract-mismatched addresses', async () => {
  const adapter = createAdapter();
  const originalFetch = global.fetch;
  global.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 200,
        isSuccess: true,
        data: {
          ...profile,
          addressReceiver: [{ ...profile.addressReceiver[0], wardId: undefined }],
        },
      }),
      {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
    );

  try {
    await assert.rejects(
      adapter.getFullProfile({
        telegramUserId: '123456',
        accessToken: 'test-access-token',
        customerId: 'customer-123',
        deviceId: 'stable-device-id',
      }),
      /BHX profile address does not match the API contract/,
    );
  } finally {
    global.fetch = originalFetch;
  }
});
