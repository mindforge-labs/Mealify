const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { Logger } = require('@nestjs/common');
const {
  BhxAuthService,
} = require('../dist/modules/auth/bhx-auth.service');
const {
  CredentialCryptoService,
} = require('../dist/modules/auth/credential-crypto.service');
const {
  BhxAuthHttpAdapter,
} = require('../dist/modules/bhx/bhx-auth-http.adapter');

function createHarness(options = {}) {
  const encryptionKey =
    options.encryptionKey ?? crypto.randomBytes(32).toString('base64');
  const credentialCrypto = new CredentialCryptoService({
    get: () => encryptionKey,
  });
  const state = {
    account: options.account ? { ...options.account } : null,
    session: {
      state: 'IDLE',
      contextJson: options.contextJson ?? {
        mealPlan: { preserved: true },
      },
    },
  };
  const prisma = {
    bhxAccount: {
      findUnique: async () => state.account && { ...state.account },
      upsert: async ({ create, update }) => {
        state.account = { ...(state.account ?? create), ...update };
        return { ...state.account };
      },
      update: async ({ data }) => {
        state.account = { ...state.account, ...data };
        return { ...state.account };
      },
    },
    conversationSession: {
      upsert: async () => ({
        state: state.session.state,
        contextJson: structuredClone(state.session.contextJson),
      }),
      update: async ({ data }) => {
        state.session.state = data.state;
        state.session.contextJson = structuredClone(data.contextJson);
      },
    },
  };
  const bhx = {
    checkPhoneExists: async () => true,
    createOtpSession: async () => ({
      sessionId: 'otp-session-id',
      expiresIn: 120,
    }),
    verifyOtp: async () => ({
      accessToken: 'access-token',
      expiresIn: 300,
      customerId: 'customer-123',
      identityKey: 'identity-key',
      refreshTokenCookie: 'plain-refresh-cookie',
    }),
    refreshAccessToken: options.refreshAccessToken ?? (async () => {
      throw new Error('Unexpected refresh call');
    }),
  };
  const service = new BhxAuthService(prisma, bhx, credentialCrypto);
  return { service, state, bhx, credentialCrypto };
}

test('refresh-cookie encryption uses authenticated ciphertext', () => {
  const encryptionKey = crypto.randomBytes(32).toString('base64');
  const service = new CredentialCryptoService({
    get: () => encryptionKey,
  });
  const encrypted = service.encrypt('refresh-cookie-value');

  assert.notEqual(encrypted, 'refresh-cookie-value');
  assert.equal(service.decrypt(encrypted), 'refresh-cookie-value');

  const parts = encrypted.split('.');
  parts[2] = Buffer.alloc(16, 1).toString('base64url');
  assert.throws(() => service.decrypt(parts.join('.')), /could not be decrypted/);
});

test('BHX adapter reads only the refresh-cookie value from Set-Cookie', async () => {
  const adapter = new BhxAuthHttpAdapter({
    get: (name) =>
      name === 'BHX_X_API_KEY'
        ? 'test-api-key'
        : 'https://api.bachhoaxanh.com',
  });
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    assert.equal(
      new URL(url).pathname,
      '/gw/bhx-api-identity/api/v1/auth/aio/verify',
    );
    assert.equal(options.headers.xapikey, 'test-api-key');
    assert.equal(options.headers.deviceid, 'device-id');
    assert.deepEqual(Object.keys(JSON.parse(options.body)).sort(), [
      'deviceId',
      'otp',
      'sessionId',
    ]);
    const response = new Response(
      JSON.stringify({
        isSuccess: true,
        data: {
          accessToken: 'access-token',
          expiresIn: 300,
          customerId: 'customer-123',
          identityKey: 'identity-key',
        },
      }),
      {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'set-cookie': 'kc_refresh_token=refresh-value; Path=/; HttpOnly',
        },
      },
    );
    response.headers.append('set-cookie', 'bhxcid=cart-id-value; Path=/');
    return response;
  };

  try {
    const result = await adapter.verifyOtp({
      sessionId: 'session-id',
      otp: '123456',
      deviceId: 'device-id',
    });
    assert.equal(result.refreshTokenCookie, 'refresh-value');
    assert.equal(result.cartIdCookie, 'cart-id-value');
  } finally {
    global.fetch = originalFetch;
  }
});

test('refresh adapter sends the three session cookies and matching identity headers', async () => {
  const adapter = new BhxAuthHttpAdapter({
    get: (name) =>
      ({
        BHX_X_API_KEY: 'test-api-key',
        BHX_API_BASE_URL: 'https://api.bachhoaxanh.com',
        BHX_AUTH_DEBUG: 'true',
      })[name],
  });
  const originalFetch = global.fetch;
  const originalLog = Logger.prototype.log;
  const logs = [];
  Logger.prototype.log = function (message) {
    logs.push(String(message));
  };
  global.fetch = async (url, options) => {
    assert.equal(
      new URL(url).pathname,
      '/gw/bhx-api-identity/api/v1/auth/aio/refresh-token',
    );
    assert.equal(options.method, 'POST');
    assert.equal(options.body, undefined);
    assert.equal(
      options.headers.cookie,
      'kc_device_id=device-123; kc_customer_id=customer-456; kc_refresh_token=refresh-cookie',
    );
    assert.equal(options.headers.deviceid, 'device-123');
    assert.equal(options.headers['customer-id'], 'customer-456');
    assert.equal(options.headers.username, '0900000000');
    assert.equal(options.headers.referer, 'https://www.bachhoaxanh.com/');
    assert.equal(options.headers.xapikey, 'test-api-key');
    return new Response(
      JSON.stringify({
        code: 200,
        isSuccess: true,
        data: {
          accessToken: 'new-access-token',
          expiresIn: 300,
          customerId: 'customer-456',
          identityKey: null,
          refreshToken: '',
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    const result = await adapter.refreshAccessToken({
      refreshTokenCookie: 'refresh-cookie',
      customerId: 'customer-456',
      deviceId: 'device-123',
      phoneNumber: '0900000000',
    });
    assert.equal(result.customerId, 'customer-456');
    assert.equal(result.accessToken, 'new-access-token');
  } finally {
    global.fetch = originalFetch;
    Logger.prototype.log = originalLog;
  }

  const logText = logs.join('\n');
  assert.match(logText, /curl\.exe --url/);
  assert.match(logText, /kc_device_id=<REDACTED>/);
  assert.match(logText, /kc_customer_id=<REDACTED>/);
  assert.match(logText, /kc_refresh_token=<REDACTED>/);
  assert.match(logText, /deviceid: <REDACTED>/);
  assert.match(logText, /customer-id: <REDACTED>/);
  assert.match(logText, /username: <REDACTED>/);
  assert.match(logText, /xapikey: <REDACTED>/);
  assert.doesNotMatch(logText, /device-123|customer-456|0900000000|refresh-cookie|test-api-key/);
});

test('BHX refresh rejection includes a sanitized server reason in logs and error', async () => {
  const adapter = new BhxAuthHttpAdapter({
    get: (name) =>
      name === 'BHX_X_API_KEY'
        ? 'test-api-key'
        : 'https://api.bachhoaxanh.com',
  });
  const originalFetch = global.fetch;
  const originalWarn = Logger.prototype.warn;
  const logs = [];
  Logger.prototype.warn = function (message) {
    logs.push(String(message));
  };
  global.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 401,
        isSuccess: false,
        messageTitle: 'Refresh denied',
        message:
          'Invalid kc_refresh_token=secret-cookie for 0900000000; token eyJhbGci.eyJzdWIi.signature',
        requestId: 'req-123',
      }),
      { status: 401, headers: { 'content-type': 'application/json' } },
    );

  try {
    await assert.rejects(
      adapter.refreshAccessToken({
        refreshTokenCookie: 'secret-cookie',
        customerId: 'customer-456',
        deviceId: 'device-123',
        phoneNumber: '0900000000',
      }),
      /Refresh denied/,
    );
  } finally {
    global.fetch = originalFetch;
    Logger.prototype.warn = originalWarn;
  }

  const logText = logs.join('\n');
  assert.match(logText, /BHX code 401/);
  assert.match(logText, /Refresh denied/);
  assert.match(logText, /kc_refresh_token=\[REDACTED\]/);
  assert.doesNotMatch(logText, /secret-cookie/);
  assert.doesNotMatch(logText, /0900000000/);
  assert.doesNotMatch(logText, /eyJhbGci/);
});

test('BHX phone preflight accepts boolean data and sends phone as a query parameter', async () => {
  const adapter = new BhxAuthHttpAdapter({
    get: (name) =>
      name === 'BHX_X_API_KEY'
        ? 'test-api-key'
        : 'https://api.bachhoaxanh.com',
  });
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    const requestUrl = new URL(url);
    assert.equal(
      requestUrl.pathname,
      '/gw/bhx-api-identity/api/v1/profile/adhoc/is-exist',
    );
    assert.equal(requestUrl.searchParams.get('phoneNumber'), '0900000000');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.deviceid, 'device-id');
    return new Response(
      JSON.stringify({ code: 0, isSuccess: true, data: true }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    assert.equal(
      await adapter.checkPhoneExists({
        phoneNumber: '0900000000',
        deviceId: 'device-id',
      }),
      true,
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('BHX adapter surfaces response status without returning API payload data', async () => {
  const adapter = new BhxAuthHttpAdapter({
    get: (name) =>
      name === 'BHX_X_API_KEY'
        ? 'test-api-key'
        : 'https://api.bachhoaxanh.com',
  });
  const originalFetch = global.fetch;
  global.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 200,
        isSuccess: false,
        message: 'do-not-expose-this-payload',
      }),
      {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
    );

  try {
    await assert.rejects(
      adapter.createOtpSession({
        phoneNumber: '0900000000',
        deviceId: 'device-id',
      }),
      (error) => {
        assert.match(error.message, /HTTP 200, BHX code 200/);
        assert.match(error.message, /\/auth\/aio\/sessions/);
        assert.doesNotMatch(error.message, /do-not-expose-this-payload/);
        return true;
      },
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('OTP login persists only encrypted refresh cookies and retains session data', async () => {
  const { service, state, bhx, credentialCrypto } = createHarness();
  let checkPhoneRequest;
  let verifyRequest;
  let createOtpRequest;
  bhx.checkPhoneExists = async (request) => {
    checkPhoneRequest = request;
    return true;
  };
  bhx.createOtpSession = async (request) => {
    createOtpRequest = request;
    return { sessionId: 'otp-session-id', expiresIn: 120 };
  };
  bhx.verifyOtp = async (request) => {
    verifyRequest = request;
    return {
      accessToken: 'access-token',
      expiresIn: 300,
      customerId: 'customer-123',
      identityKey: 'identity-key',
      refreshTokenCookie: 'plain-refresh-cookie',
      cartIdCookie: 'cart-id-cookie-value',
    };
  };

  await service.requestOtp('123456', '090 000 0000');
  const result = await service.verifyOtp('123456', '123456');

  assert.deepEqual(result, {
    customerId: 'customer-123',
    phoneNumber: '0900000000',
  });
  assert.equal(checkPhoneRequest.phoneNumber, '0900000000');
  assert.equal(checkPhoneRequest.deviceId, createOtpRequest.deviceId);
  assert.deepEqual(createOtpRequest, {
    phoneNumber: '0900000000',
    deviceId: checkPhoneRequest.deviceId,
  });
  assert.equal(verifyRequest.sessionId, 'otp-session-id');
  assert.equal(verifyRequest.deviceId, createOtpRequest.deviceId);
  assert.equal('wardId' in verifyRequest, false);
  assert.equal(state.account.phoneNumber, '0900000000');
  assert.notEqual(
    state.account.refreshTokenCiphertext,
    'plain-refresh-cookie',
  );
  assert.equal(
    credentialCrypto.decrypt(state.account.refreshTokenCiphertext),
    'plain-refresh-cookie',
  );
  assert.notEqual(state.account.cartIdCiphertext, 'cart-id-cookie-value');
  assert.equal(
    credentialCrypto.decrypt(state.account.cartIdCiphertext),
    'cart-id-cookie-value',
  );
  assert.deepEqual(state.session.contextJson.mealPlan, { preserved: true });
  assert.equal(state.session.contextJson.auth, undefined);
  assert.deepEqual(await service.getAuthenticatedContext('123456'), {
    accessToken: 'access-token',
    customerId: 'customer-123',
    deviceId: createOtpRequest.deviceId,
    cartId: 'cart-id-cookie-value',
  });
});

test('OTP session is not created when phone preflight says the account is absent', async () => {
  const { service, bhx } = createHarness();
  let createCalls = 0;
  bhx.checkPhoneExists = async () => false;
  bhx.createOtpSession = async () => {
    createCalls += 1;
    return { sessionId: 'unexpected-session', expiresIn: 120 };
  };

  await assert.rejects(
    service.requestOtp('123456', '0900000000'),
    /No BHX account exists/,
  );
  assert.equal(createCalls, 0);
});

test('expired OTP sessions are removed before retrying', async () => {
  const { service, state } = createHarness({
    contextJson: {
      auth: {
        pendingOtp: {
          phoneNumber: '0900000000',
          sessionId: 'expired-session',
          deviceId: 'stable-device-id',
          expiresAt: '2000-01-01T00:00:00.000Z',
        },
      },
    },
  });

  await assert.rejects(
    service.verifyOtp('123456', '123456'),
    /BHX OTP session has expired/,
  );
  assert.equal(state.session.contextJson.auth, undefined);
});

test('parallel access-token requests share a serialized refresh and persist rotation', async () => {
  const encryptionKey = crypto.randomBytes(32).toString('base64');
  const cryptoService = new CredentialCryptoService({
    get: () => encryptionKey,
  });
  let refreshCalls = 0;
  const { service, state, credentialCrypto } = createHarness({
    encryptionKey,
    account: {
      telegramUserId: '123456',
      phoneNumber: '0900000000',
      customerId: 'customer-123',
      deviceId: 'stable-device-id',
      refreshTokenCiphertext: cryptoService.encrypt('old-refresh-cookie'),
      cartIdCiphertext: cryptoService.encrypt('old-cart-id'),
      identityKey: 'identity-key',
    },
    refreshAccessToken: async (request) => {
      refreshCalls += 1;
      assert.equal(request.refreshTokenCookie, 'old-refresh-cookie');
      assert.equal(request.customerId, 'customer-123');
      assert.equal(request.deviceId, 'stable-device-id');
      assert.equal(request.phoneNumber, '0900000000');
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {
        accessToken: 'refreshed-access-token',
        expiresIn: 300,
        customerId: 'customer-123',
        refreshTokenCookie: 'rotated-refresh-cookie',
        cartIdCookie: 'rotated-cart-id',
      };
    },
  });

  const contexts = await Promise.all(
    Array.from({ length: 5 }, () =>
      service.getAuthenticatedContext('123456'),
    ),
  );

  assert.equal(refreshCalls, 1);
  assert.ok(
    contexts.every(
      (context) =>
        context.accessToken === 'refreshed-access-token' &&
        context.cartId === 'rotated-cart-id',
    ),
  );
  assert.equal(
    credentialCrypto.decrypt(state.account.refreshTokenCiphertext),
    'rotated-refresh-cookie',
  );
  assert.equal(
    credentialCrypto.decrypt(state.account.cartIdCiphertext),
    'rotated-cart-id',
  );
});
