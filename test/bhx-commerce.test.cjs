const assert = require('node:assert/strict');
const test = require('node:test');
const { BadGatewayException } = require('@nestjs/common');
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

const context = {
  telegramUserId: '123456',
  accessToken: 'test-access-token',
  customerId: 'customer-123',
  deviceId: 'stable-device-id',
  phoneNumber: '0900000000',
};

test('product search sends authenticated headers and maps the search result contract', async () => {
  const adapter = createAdapter();
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    assert.equal(new URL(url).pathname, '/gw/search/v2/DataSearch');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.authorization, 'Bearer test-access-token');
    assert.equal(options.headers['customer-id'], 'customer-123');
    assert.equal(options.headers.deviceid, 'stable-device-id');
    assert.equal(options.headers.username, '0900000000');
    assert.equal(options.headers.xapikey, 'test-api-key');
    assert.deepEqual(JSON.parse(options.body), {
      keywords: 'trứng gà',
      provinceId: 1020,
      storeId: 14493,
      wardId: 101463,
      pageIndex: 0,
      pageSize: 10,
      userId: 123,
    });
    return new Response(
      JSON.stringify([
        {
          productId: 228775,
          name: 'Trứng gà hộp 10 quả',
          productType: 0,
          scenario: 4,
          price: 28000,
        },
      ]),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    assert.deepEqual(
      await adapter.searchProducts(context, {
        keywords: 'trứng gà',
        provinceId: 1020,
        storeId: 14493,
        wardId: 101463,
        pageIndex: 0,
        pageSize: 10,
        userId: 123,
      }),
      [
        {
          productId: 228775,
          name: 'Trứng gà hộp 10 quả',
          productType: 0,
          scenario: 4,
          price: 28000,
        },
      ],
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('recommended-store lookup sends location and cartId as query parameters', async () => {
  const adapter = createAdapter();
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    const requestUrl = new URL(url);
    assert.equal(
      requestUrl.pathname,
      '/gw/cart/api/OrderV2/GetRecommandStores',
    );
    assert.equal(options.method, 'GET');
    assert.deepEqual(
      Object.fromEntries(requestUrl.searchParams.entries()),
      {
        lat: '10.123',
        lng: '106.456',
        cartId: 'test-cart-id',
        provinceId: '1020',
        wardId: '101463',
      },
    );
    return new Response(
      JSON.stringify([
        {
          StoreId: 14493,
          StoreName: 'Test BHX store',
          Distance: 2.45,
        },
      ]),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    assert.deepEqual(
      await adapter.getRecommendedStores(context, {
        lat: 10.123,
        lng: 106.456,
        cartId: 'test-cart-id',
        provinceId: 1020,
        wardId: 101463,
      }),
      [{ StoreId: 14493, StoreName: 'Test BHX store', Distance: 2.45 }],
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('set-cart-location unwraps and normalizes its success envelope', async () => {
  const adapter = createAdapter();
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    assert.equal(
      new URL(url).pathname,
      '/gw/cart/api/OrderV2/SetCartByLocation',
    );
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), {
      data: {
        cartId: 'test-cart-id',
        OldStore: 14493,
        lat: 10.123,
        long: 106.456,
        wardId: 101463,
      },
      provinceId: 1020,
      storeId: 14493,
      wardId: 101463,
    });
    return new Response(
      JSON.stringify({
        HttpCode: 200,
        ResultCode: 0,
        Value: {
          CartId: 'test-cart-id',
          Cart: [
            {
              ListCartItemBuy: [],
            },
          ],
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    assert.deepEqual(
      await adapter.setCartByLocation(context, {
        data: {
          cartId: 'test-cart-id',
          OldStore: 14493,
          lat: 10.123,
          long: 106.456,
          wardId: 101463,
        },
        provinceId: 1020,
        storeId: 14493,
        wardId: 101463,
      }),
      {
        CartId: 'test-cart-id',
        Cart: { ListCartItemBuy: [] },
      },
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('Add response envelope normalizes cart groups into the workflow contract', async () => {
  const adapter = createAdapter();
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    assert.equal(new URL(url).pathname, '/gw/cart/api/OrderV2/Add');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.referer, 'https://www.bachhoaxanh.com/');
    assert.equal(options.headers['access-control-allow-origin'], undefined);
    return new Response(
      JSON.stringify({
        HttpCode: 200,
        ResultCode: 0,
        Message: 'Lấy data thành công',
        Value: {
          CartId: 'test-cart-id',
          Cart: [
            {
              Title: 'Đơn có sẵn, giao ngay',
              ListCartItemBuy: [
                {
                  GuildId: 'test-line-id',
                  Id: 333450,
                  Name: 'Sản phẩm kiểm thử',
                  Price: 14000,
                  QuantityInCart: 1,
                },
              ],
            },
          ],
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    assert.deepEqual(
      await adapter.addToCart(context, {
        provinceId: 1020,
        wardId: 101463,
        districtId: 0,
        storeId: 14493,
        cartId: 'test-cart-id',
        productId: 333450,
        quantity: 1,
        productType: 1,
        scenario: 4,
        preDateBuy: '',
        listPromotion: [],
      }),
      {
        CartId: 'test-cart-id',
        Cart: {
          ListCartItemBuy: [
            {
              GuildId: 'test-line-id',
              Id: 333450,
              Name: 'Sản phẩm kiểm thử',
              Price: 14000,
              QuantityInCart: 1,
            },
          ],
        },
      },
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('validateCart sends the observed fields and unwraps the success envelope', async () => {
  const adapter = createAdapter();
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    assert.equal(new URL(url).pathname, '/gw/cart/api/OrderV2/validateCart');
    assert.deepEqual(JSON.parse(options.body), {
      provinceId: 1020,
      wardId: 101463,
      districtId: 0,
      storeId: 14493,
      token: '',
      us: '0900000000',
      data: { cartId: 'test-cart-id', wardId: 101463 },
    });
    return new Response(
      JSON.stringify({
        HttpCode: 200,
        ResultCode: 0,
        Message: 'Validate thành công',
        Value: {
          MessageValidate: '',
          MessageBill: '',
          isBillPromotion: false,
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    assert.deepEqual(
      await adapter.validateCart(context, {
        provinceId: 1020,
        wardId: 101463,
        districtId: 0,
        storeId: 14493,
        token: '',
        us: '0900000000',
        data: { cartId: 'test-cart-id', wardId: 101463 },
      }),
      {
        MessageValidate: '',
        MessageBill: '',
        isBillPromotion: false,
      },
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('commerce adapter rejects unsuccessful BHX result envelopes', async () => {
  const adapter = createAdapter();
  const originalFetch = global.fetch;
  global.fetch = async () =>
    new Response(
      JSON.stringify({
        HttpCode: 200,
        ResultCode: 12,
        Message: 'Request rejected',
        Value: [],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );

  try {
    await assert.rejects(
      adapter.searchProducts(context, {
        keywords: 'test',
        provinceId: 1020,
        storeId: 14493,
        wardId: 101463,
        pageIndex: 0,
        pageSize: 10,
        userId: 123,
      }),
      BadGatewayException,
    );
  } finally {
    global.fetch = originalFetch;
  }
});
