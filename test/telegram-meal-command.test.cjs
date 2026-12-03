const assert = require('node:assert/strict');
const test = require('node:test');
const {
  TelegramBotService,
} = require('../dist/modules/messaging/telegram-bot.service');

function createBot(mealPlanning, token, commerce = {}) {
  const bot = new TelegramBotService(
    { get: () => undefined },
    {},
    mealPlanning,
    commerce,
  );
  if (token) {
    bot.token = token;
  }
  return bot;
}

test('/profile returns the linked BHX profile and saved addresses', async () => {
  let requestedTelegramUserId;
  const bot = createBot(
    {},
    undefined,
    {
      getProfile: async (telegramUserId) => {
        requestedTelegramUserId = telegramUserId;
        return {
          fullName: 'Nguyễn An',
          phoneNumber: '0900000000',
          addressReceiver: [
            {
              addressId: 321,
              address: '12 Đường Mẫu',
              provinceId: 79,
              provinceName: 'TP. Hồ Chí Minh',
              wardId: 26734,
              wardName: 'Phường Bến Thành',
              lat: 10.77,
              lng: 106.69,
            },
          ],
        };
      },
    },
  );

  const response = await bot.handleCommand('123456', '/profile');

  assert.equal(requestedTelegramUserId, '123456');
  assert.match(response, /Hồ sơ BHX/);
  assert.match(response, /Nguyễn An/);
  assert.match(response, /0900000000/);
  assert.match(response, /12 Đường Mẫu \(ID: 321\)/);
  assert.match(response, /Phường Bến Thành, TP\. Hồ Chí Minh/);
});

test('/verify clears the old cart context after a successful OTP login', async () => {
  const calls = [];
  const bot = new TelegramBotService(
    { get: () => undefined },
    {
      verifyOtp: async () => {
        calls.push('verify');
        return { customerId: 'customer-123', phoneNumber: '0900000000' };
      },
    },
    {},
    {
      resetForNewBhxSession: async (telegramUserId) => {
        calls.push(`reset:${telegramUserId}`);
      },
    },
  );

  const response = await bot.handleCommand('123456', '/verify 123456');

  assert.deepEqual(calls, ['verify', 'reset:123456']);
  assert.match(response, /cart mới/);
  assert.match(response, /cart cũ không còn/);
});

test('/location sets up the selected saved address and current store', async () => {
  let actualRequest;
  const bot = createBot(
    {},
    undefined,
    {
      prepareDeliveryLocation: async (telegramUserId, input) => {
        actualRequest = { telegramUserId, input };
        return {
          address: { address: '12 Đường Mẫu' },
          selectedStore: { StoreName: 'BHX Bến Thành', StoreId: 14493 },
        };
      },
    },
  );

  const response = await bot.handleCommand('123456', '/location 321 14493');

  assert.deepEqual(actualRequest, {
    telegramUserId: '123456',
    input: { existingAddressId: 321, oldStoreId: 14493 },
  });
  assert.match(response, /12 Đường Mẫu/);
  assert.match(response, /BHX Bến Thành \(ID: 14493\)/);
});

test('/search formats BHX products with IDs and prices', async () => {
  let actualRequest;
  const bot = createBot(
    {},
    undefined,
    {
      searchProducts: async (telegramUserId, keywords) => {
        actualRequest = { telegramUserId, keywords };
        return [
          {
            productId: 333450,
            name: 'Thịt heo xay',
            productType: 1,
            scenario: 4,
            price: 14000,
          },
        ];
      },
    },
  );

  const response = await bot.handleCommand(
    '123456',
    '/search thịt heo xay',
  );

  assert.deepEqual(actualRequest, {
    telegramUserId: '123456',
    keywords: 'thịt heo xay',
  });
  assert.match(response, /Thịt heo xay/);
  assert.match(response, /ID: 333450/);
  assert.match(response, /14\.000 đ/);
});

test('/add adds a selected search result with the requested quantity', async () => {
  let actualRequest;
  const bot = createBot(
    {},
    undefined,
    {
      addToCart: async (...args) => {
        actualRequest = args;
        return {
          CartId: 'test-cart-id',
          Cart: {
            ListCartItemBuy: [
              {
                GuildId: 'line-id',
                Id: 333450,
                Name: 'Thịt heo xay',
                Price: 14000,
                QuantityInCart: 2,
              },
            ],
          },
        };
      },
    },
  );

  const response = await bot.handleCommand('123456', '/add 333450 2');

  assert.deepEqual(actualRequest, ['123456', 333450, 2]);
  assert.match(response, /Đã thêm Thịt heo xay vào giỏ/);
  assert.match(response, /Số lượng hiện tại: 2/);
});

test('/meal extracts a numeric serving count and formats dinner suggestions', async () => {
  let actualRequest;
  const bot = createBot({
    suggestMeals: async (telegramUserId, request) => {
      assert.equal(telegramUserId, '123456');
      actualRequest = request;
      return {
        servings: request.servings,
        suggestions: [
          {
            optionId: 'dinner-1',
            dishName: 'Cá kho tộ',
            description: 'Món ăn đậm đà, dễ nấu.',
            imageSourceUrl: 'https://example.com/ca-kho-to',
            ingredients: [
              { name: 'Cá', quantity: 400, unit: 'g' },
              { name: 'Nước mắm', quantity: 2, unit: 'muỗng canh' },
            ],
          },
          {
            optionId: 'dinner-2',
            dishName: 'Gà rang gừng',
            description: 'Món gà thơm gừng.',
            imageSourceUrl: 'https://example.com/ga-rang-gung',
            ingredients: [{ name: 'Thịt gà', quantity: 500, unit: 'g' }],
          },
          {
            optionId: 'dinner-3',
            dishName: 'Đậu hũ sốt cà',
            description: 'Món chay nhanh gọn.',
            imageSourceUrl: 'https://example.com/dau-hu-sot-ca',
            ingredients: [{ name: 'Đậu hũ', quantity: 3, unit: 'miếng' }],
          },
        ],
      };
    },
  });

  const response = await bot.handleCommand(
    '123456',
    '/meal Gợi ý món dễ nấu cho 3 người',
  );

  assert.deepEqual(actualRequest, {
    requestText: 'Gợi ý món dễ nấu cho 3 người',
    servings: 3,
    mealSlots: ['dinner'],
  });
  assert.match(response, /Gợi ý bữa tối cho 3 người/);
  assert.doesNotMatch(response, /giả sử gia đình/);
  assert.match(response, /Ảnh tham khảo \(nguồn web\): https:\/\/example\.com\/ca-kho-to/);
  assert.match(response, /Cá kho tộ \(dinner-1\)/);
  assert.match(response, /Cá 400 g, Nước mắm 2 muỗng canh/);
  assert.match(response, /Gà rang gừng \(dinner-2\)/);
  assert.match(response, /Đậu hũ sốt cà \(dinner-3\)/);
});

test('/meal accepts Vietnamese number words for servings', async () => {
  let actualRequest;
  const bot = createBot({
    suggestMeals: async (_telegramUserId, request) => {
      actualRequest = request;
      return { servings: request.servings, suggestions: [] };
    },
  });

  const response = await bot.handleCommand(
    '123456',
    '/meal món chay cho hai người',
  );

  assert.equal(actualRequest.servings, 2);
  assert.match(response, /Gợi ý bữa tối cho 2 người/);
  assert.doesNotMatch(response, /giả sử gia đình/);
});

test('/meal assumes a family of four when serving count is omitted', async () => {
  let actualRequest;
  const bot = createBot({
    suggestMeals: async (_telegramUserId, request) => {
      actualRequest = request;
      return { servings: request.servings, suggestions: [] };
    },
  });

  const response = await bot.handleCommand(
    '123456',
    '/meal Gợi ý món dễ nấu',
  );

  assert.equal(actualRequest.servings, 4);
  assert.match(response, /giả sử gia đình bạn có 4 người/);
  assert.match(response, /Gợi ý bữa tối cho 4 người/);
});

test('/meal sends a grounded image source with a large Telegram link preview', async () => {
  const bot = createBot({
    suggestMeals: async (_telegramUserId, request) => ({
      servings: request.servings,
      suggestions: [
        {
          optionId: 'dinner-1',
          dishName: 'Canh cá',
          description: 'Canh cá nấu thanh nhẹ.',
          imageSourceUrl: 'https://example.com/canh-ca',
          ingredients: [{ name: 'Cá', quantity: 300, unit: 'g' }],
        },
      ],
    }),
  }, 'test-telegram-token');
  const originalFetch = global.fetch;
  let requestBody;
  global.fetch = async (url, options) => {
    assert.equal(
      url,
      'https://api.telegram.org/bottest-telegram-token/sendMessage',
    );
    requestBody = JSON.parse(options.body);
    return new Response(
      JSON.stringify({ ok: true, result: { message_id: 1 } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await bot.handleUpdate({
      message: {
        chat: { id: 123456, type: 'private' },
        from: { id: 123456 },
        text: '/meal món chay',
      },
    });
  } finally {
    global.fetch = originalFetch;
  }

  assert.equal(requestBody.chat_id, 123456);
  assert.match(requestBody.text, /Ảnh tham khảo \(nguồn web\)/);
  assert.match(requestBody.text, /https:\/\/example\.com\/canh-ca/);
  assert.deepEqual(requestBody.link_preview_options, {
    is_disabled: false,
    prefer_large_media: true,
  });
});

test('/meal rejects explicit serving counts outside the supported range', async () => {
  const bot = createBot({
    suggestMeals: async () => {
      throw new Error('Planner should not be called');
    },
  });

  await assert.rejects(
    bot.handleCommand('123456', '/meal cho 12 người'),
    /Số người ăn phải từ 1 đến 10/,
  );
});

test('/meal without a request returns usage guidance without calling the planner', async () => {
  const bot = createBot({
    suggestMeals: async () => {
      throw new Error('Planner should not be called');
    },
  });

  await assert.rejects(
    bot.handleCommand('123456', '/meal   '),
    /Dùng: \/meal <yêu cầu gợi ý món ăn>/,
  );
});
