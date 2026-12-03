const assert = require('node:assert/strict');
const test = require('node:test');
const {
  GeminiMealPlannerProvider,
} = require('../dist/modules/agent/gemini-meal-planner.provider');
const {
  MealPlanningService,
} = require('../dist/modules/agent/meal-planning.service');
const {
  ShoppingListBuilder,
} = require('../dist/modules/agent/shopping-list.builder');

test('shopping list combines matching ingredient names and units deterministically', () => {
  const builder = new ShoppingListBuilder();
  const list = builder.build([
    {
      slot: 'lunch',
      dishName: 'Fried rice',
      description: 'Rice dish',
      ingredients: [
        { name: 'Rice', quantity: 100, unit: 'g' },
        { name: 'Egg', quantity: 1, unit: 'piece' },
      ],
    },
    {
      slot: 'dinner',
      dishName: 'Rice soup',
      description: 'Soup',
      ingredients: [
        { name: ' rice ', quantity: 50, unit: 'G' },
        { name: 'Egg', quantity: 2, unit: 'piece' },
      ],
    },
  ]);

  assert.deepEqual(list, [
    {
      name: 'Rice',
      quantity: 150,
      unit: 'g',
      usedIn: ['Fried rice', 'Rice soup'],
    },
    {
      name: 'Egg',
      quantity: 3,
      unit: 'piece',
      usedIn: ['Fried rice', 'Rice soup'],
    },
  ]);
});

test('meal planning waits for selection and builds a list only from selected meals', async () => {
  const state = {
    contextJson: {
      auth: { linked: true },
      commerce: { cartId: 'existing-cart' },
    },
  };
  const generatedSuggestions = [
    {
      slot: 'lunch',
      dishName: 'Vegetable soup',
      description: 'Light soup',
      ingredients: [{ name: 'Carrot', quantity: 100, unit: 'g' }],
    },
    {
      slot: 'lunch',
      dishName: 'Fried rice',
      description: 'Quick lunch',
      ingredients: [
        { name: 'Rice', quantity: 100, unit: 'g' },
        { name: 'Egg', quantity: 2, unit: 'piece' },
      ],
    },
    {
      slot: 'lunch',
      dishName: 'Noodle soup',
      description: 'Warm soup',
      ingredients: [{ name: 'Noodles', quantity: 120, unit: 'g' }],
    },
    {
      slot: 'dinner',
      dishName: 'Rice soup',
      description: 'Simple soup',
      ingredients: [{ name: 'Rice', quantity: 50, unit: 'g' }],
    },
    {
      slot: 'dinner',
      dishName: 'Fish stew',
      description: 'Fish with vegetables',
      ingredients: [{ name: 'Fish', quantity: 200, unit: 'g' }],
    },
    {
      slot: 'dinner',
      dishName: 'Chicken curry',
      description: 'Mild curry',
      ingredients: [{ name: 'Chicken', quantity: 200, unit: 'g' }],
    },
  ];
  const prisma = {
    conversationSession: {
      upsert: async () => ({
        contextJson: structuredClone(state.contextJson),
      }),
      findUnique: async () => ({
        contextJson: structuredClone(state.contextJson),
      }),
      update: async ({ data }) => {
        state.contextJson = structuredClone(data.contextJson);
      },
    },
  };
  const planner = {
    generateMealSuggestions: async () => ({
      suggestions: generatedSuggestions,
    }),
  };
  const service = new MealPlanningService(
    prisma,
    planner,
    new ShoppingListBuilder(),
  );

  const result = await service.suggestMeals('123456', {
    requestText: 'Simple meals',
    date: '2026-12-02',
    servings: 2,
    mealSlots: ['lunch', 'dinner'],
  });

  assert.equal(result.suggestions.length, 6);
  assert.deepEqual(
    result.suggestions.map((option) => option.optionId),
    ['lunch-1', 'lunch-2', 'lunch-3', 'dinner-1', 'dinner-2', 'dinner-3'],
  );
  assert.equal(state.contextJson.agent.state, 'AWAITING_MEAL_SELECTION');
  assert.equal(state.contextJson.agent.shoppingList, undefined);
  assert.deepEqual(state.contextJson.auth, { linked: true });
  assert.deepEqual(state.contextJson.commerce, { cartId: 'existing-cart' });

  await assert.rejects(
    service.buildShoppingListForSelection('123456', {
      suggestionId: result.suggestionId,
      selectedOptionIds: ['lunch-1', 'lunch-3'],
    }),
    /at most one meal option for each meal slot/,
  );

  const selected = await service.buildShoppingListForSelection('123456', {
    suggestionId: result.suggestionId,
    selectedOptionIds: ['lunch-2'],
  });

  assert.deepEqual(selected.mealPlan.meals.map((meal) => meal.dishName), [
    'Fried rice',
  ]);
  assert.deepEqual(selected.shoppingList, [
    {
      name: 'Rice',
      quantity: 100,
      unit: 'g',
      usedIn: ['Fried rice'],
    },
    {
      name: 'Egg',
      quantity: 2,
      unit: 'piece',
      usedIn: ['Fried rice'],
    },
  ]);
  assert.equal(state.contextJson.agent.state, 'SHOPPING_LIST_READY');
  assert.deepEqual(state.contextJson.agent.selectedOptionIds, ['lunch-2']);
  assert.deepEqual(state.contextJson.auth, { linked: true });
  assert.deepEqual(state.contextJson.commerce, { cartId: 'existing-cart' });
});

test('meal planning rejects repeated options from the provider', async () => {
  const prisma = {
    conversationSession: {
      upsert: async () => {
        throw new Error('Should not persist invalid options');
      },
    },
  };
  const planner = {
    generateMealSuggestions: async () => ({
      suggestions: ['One', 'Two', 'Three'].map((description) => ({
        slot: 'dinner',
        dishName: 'Chicken soup',
        description,
        ingredients: [{ name: 'Chicken', quantity: 200, unit: 'g' }],
      })),
    }),
  };
  const service = new MealPlanningService(
    prisma,
    planner,
    new ShoppingListBuilder(),
  );

  await assert.rejects(
    service.suggestMeals('123456', {
      requestText: 'Dinner',
      servings: 2,
      mealSlots: ['dinner'],
    }),
    /did not return the required options/,
  );
});

test('Gemini provider uses Google Search grounding and structured image sources', async () => {
  const provider = new GeminiMealPlannerProvider({
    get: (name) =>
      ({
        GEMINI_API_KEY: 'test-gemini-key',
        GEMINI_MODEL: 'gemini-test-model',
      })[name],
  });
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    const requestUrl = new URL(url);
    assert.equal(
      requestUrl.pathname,
      '/v1beta/models/gemini-test-model:generateContent',
    );
    assert.equal(requestUrl.search, '');
    assert.equal(options.headers['x-goog-api-key'], 'test-gemini-key');
    const body = JSON.parse(options.body);
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    assert.ok(body.generationConfig.responseJsonSchema.properties.suggestions);
    assert.ok(
      body.generationConfig.responseJsonSchema.properties.suggestions.items
        .properties.imageSourceUrl,
    );
    assert.deepEqual(body.tools, [{ google_search: {} }]);
    assert.match(
      body.systemInstruction.parts[0].text,
      /Use the enabled Google Search grounding tool/,
    );
    assert.match(
      body.systemInstruction.parts[0].text,
      /Always write every user-facing value in natural Vietnamese/,
    );
    assert.match(
      body.systemInstruction.parts[0].text,
      /everyday Vietnamese home-cooked meals/,
    );
    assert.match(
      body.contents[0].parts[0].text,
      /Yêu cầu và sở thích của người dùng: Dinner/,
    );
    assert.match(
      body.systemInstruction.parts[0].text,
      /Never invent or guess URLs/,
    );
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    suggestions: [
                      {
                        slot: 'dinner',
                        dishName: 'Canh cá',
                        description: 'Canh cá nấu thanh nhẹ',
                        imageSourceUrl: 'https://example.com/canh-ca',
                        ingredients: [
                          { name: 'Cá', quantity: 100, unit: 'g' },
                        ],
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    const result = await provider.generateMealSuggestions({
      requestText: 'Dinner',
      servings: 2,
      mealSlots: ['dinner'],
    });
    assert.deepEqual(result.suggestions[0].ingredients[0], {
      name: 'Cá',
      quantity: 100,
      unit: 'g',
    });
  } finally {
    global.fetch = originalFetch;
  }
});

test('Gemini provider fails explicitly when the API key is missing', async () => {
  const provider = new GeminiMealPlannerProvider({ get: () => undefined });

  await assert.rejects(
    provider.generateMealSuggestions({
      requestText: 'Dinner',
      servings: 2,
      mealSlots: ['dinner'],
    }),
    /GEMINI_API_KEY is required/,
  );
});
