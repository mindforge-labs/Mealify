# BHX Authentication & Session Management (MVP)

## Purpose

Tài liệu mô tả luồng xác thực BHX thực tế đã reverse từ Web BHX.

Authentication là điều kiện tiên quyết cho toàn bộ Ecommerce Flow:

```text
Search Product

Cart

Checkout

Payment

Order
```

Tất cả API Ecommerce đều yêu cầu:

```http
Authorization: Bearer {accessToken}
```

---

# Authentication Architecture

BHX sử dụng:

```text
Phone Number
    ↓
Check phone exists
    ↓
Create Login Session
    ↓
OTP
    ↓
Verify OTP
    ↓
Access Token
    ↓
Set Refresh Token Cookie
    ↓
Refresh Access Token
```

---

# Important Concepts

## Access Token

Dùng để gọi:

```text
Cart APIs

Payment APIs

Order APIs
```

Lifecycle:

```text
5 phút
```

Response:

```json
{
  "expiresIn": 300
}
```

Không lưu DB.

Chỉ cache.

---

## Refresh Token

Dùng để sinh Access Token mới.

Lifecycle:

```text
180 ngày
```

Response:

```json
{
  "refreshExpiresIn": 15552000
}
```

Phải lưu DB.

---

## CustomerId

Định danh tài khoản BHX.

Ví dụ:

```text
<customer-id>
```

Được sử dụng trong hầu hết Ecommerce APIs.

Phải lưu DB.

---

## DeviceId

Định danh thiết bị.

Ví dụ:

```text
<stable-device-uuid>
```

Quan trọng ngang Refresh Token.

Đã xác minh:

```text
Nếu thay đổi hoặc mất deviceId
→ session có thể mất hiệu lực.
```

Phải lưu DB.

Không được tự generate lại sau khi login thành công.

---

# Required Persisted Data

## Table: bhx_account

```sql
CREATE TABLE bhx_account (

    telegram_user_id VARCHAR(32) PRIMARY KEY,

    phone_number VARCHAR(20),

    customer_id VARCHAR(50),

    device_id VARCHAR(100),

    refresh_token_ciphertext TEXT,

    cart_id_ciphertext TEXT,

    identity_key TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

`refresh_token_ciphertext` là giá trị `kc_refresh_token` được mã hóa bằng AES-256-GCM ở backend. Dùng IV ngẫu nhiên cho mỗi lần mã hóa; khóa 32 byte phải được cung cấp qua secret của môi trường deploy, không lưu cùng database.

Cookie `bhxcid` chứa cart ID của user. Backend mã hóa cookie này vào `cart_id_ciphertext` và truyền cart ID vào commerce workflow; không yêu cầu người dùng tự nhập cart ID. Cookie được lấy từ `Set-Cookie` của phản hồi xác thực/refresh nếu BHX trả về.

Mỗi lần xác thực OTP thành công, BHX tạo cart ID mới và xóa các sản phẩm chưa checkout trong cart cũ. Sau OTP, backend xóa cart/location state cũ khỏi commerce context nhưng giữ nguyên context của đơn đã tạo hoặc đang thanh toán.

---

# Runtime Access Token Cache

MVP chạy một backend instance nên cache access token trong bộ nhớ của process, không cần Redis.

Key

```text
bhx:access-token:{telegramUserId}
```

Value

```text
accessToken
```

TTL

```text
Tối đa 270 giây
```

Nếu BHX trả `expiresIn` nhỏ hơn 270 giây, dùng giá trị nhỏ hơn đó. Cache mất khi process restart; backend sẽ dùng refresh cookie đã lưu để lấy access token mới. Nếu triển khai nhiều instance, chuyển cache và cơ chế đồng bộ refresh sang Redis.

---

# Login Workflow

```text
Phone Number

↓

Create Login Session

↓

sessionId

↓

Verify OTP

↓

Receive Access Token

↓

Capture Refresh Token Cookie

↓

Persist Session

↓

Refresh Access Token

↓

Commerce APIs
```

---

# Step 1 - Check Phone and Create Login Session

## Purpose

Kiểm tra số điện thoại BHX trước, sau đó yêu cầu gửi OTP.

---

## Check Phone URL

```http
GET
https://api.bachhoaxanh.com/gw/bhx-api-identity/api/v1/profile/adhoc/is-exist?phoneNumber=<phoneNumber>
```

The response's `data` field is a boolean. Create the OTP session only when it is `true`.

## Create Session URL

```http
POST
https://api.bachhoaxanh.com/gw/bhx-api-identity/api/v1/auth/aio/sessions
```

Both requests send the same generated or persisted `deviceid` header.

---

## Create Session Request

```json
{
  "phoneNumber": "<phoneNumber>"
}
```

---

## Response

```json
{
  "code": 200,
  "isSuccess": true,
  "data": {
    "flow": "otp",
    "sessionId": "<session-id>",
    "expiresIn": 120
  }
}
```

---

## Required Response Fields

```json
{
  "sessionId":
    "c9025c36-6fc6-447c-a9fe-4e7d75a7e503",

  "expiresIn": 120
}
```

---

## Temporary Storage

```json
{
  "phoneNumber": "<phoneNumber>",
  "sessionId": "<session-id>",

  "expiredIn": 120
}
```

---

# Step 2 - Verify OTP

## Purpose

Xác thực OTP để đăng nhập.

---

## URL

```http
POST
https://api.bachhoaxanh.com/gw/bhx-api-identity/api/v1/auth/aio/verify
```

---

## Request

```json
{
  "sessionId": "<session-id>",

  "otp": "<otp>",

  "deviceId": "<stable-device-uuid>"
}
```

---

## Response

```json
{
  "code": 200,

  "isSuccess": true,

  "data": {

    "accessToken": "...",

    "tokenType":
      "Bearer",

    "expiresIn": 300,

    "refreshExpiresIn": 15552000,

    "customerId":
      "<customer-id>",

    "identityKey":
      "<identity-key>"
  }
}
```

---

## Required Response Fields

```json
{
  "accessToken": "...",

  "expiresIn": 300,

  "customerId":
      "<customer-id>",

  "identityKey":
      "<identity-key>"
}
```

---

# IMPORTANT - Refresh Token Cookie

Refresh Token KHÔNG nằm trong JSON Response.

Response sẽ set cookie:

```http
Set-Cookie

kc_refresh_token=...

kc_customer_id=<customer-id>

kc_device_id=<stable-device-uuid>
```

---

## Cookie Handling ở Backend

Telegram Bot API không giữ cookie BHX. Backend gọi BHX trực tiếp nên backend phải đọc header `Set-Cookie`, lấy các cặp cookie `tên=giá_trị` cần thiết và tự gửi chúng trong header `Cookie` ở các request tiếp theo. Các thuộc tính như `Path`, `HttpOnly`, `Secure`, `SameSite` là metadata, không gửi lại như cookie values.

Request refresh đã kiểm thử hiện dùng:

```http
Cookie: kc_refresh_token=<refresh-token>
```

Chỉ lưu các cookie thực sự cần theo request đã kiểm thử. Nếu sau này xác nhận refresh cần `kc_customer_id` hoặc `kc_device_id`, lưu các giá trị đó cùng refresh cookie và gửi theo đúng contract đã xác minh.

Không gửi cookie/token cho Telegram, LLM hoặc log. Nếu response refresh trả `Set-Cookie` mới cho `kc_refresh_token`, mã hóa và cập nhật giá trị mới vào DB ngay; nếu không có cookie mới thì giữ giá trị hiện tại.

---

## Persist

```json
{
  "phoneNumber":
      "<phoneNumber>",

  "customerId":
      "<customer-id>",

  "deviceId":
      "<stable-device-uuid>",

  "refreshTokenCiphertext":
      "encrypted kc_refresh_token",

  "identityKey":
      "<identity-key>"
}
```

---

# DeviceId Strategy

## Critical Rule

DeviceId phải ổn định.

Không được:

```text
Generate random deviceId
mỗi lần login
```

Không được:

```text
Generate random deviceId
mỗi lần refresh
```

---

## Recommended Strategy

Lần đầu user login:

```text
Generate UUID
```

Ví dụ:

```text
<stable-device-uuid>
```

---

Sau Verify OTP thành công:

```text
Persist DeviceId
```

---

Từ đó trở đi:

```text
LUÔN sử dụng cùng DeviceId
```

cho:

```text
Refresh Token

Cart

Payment

Order
```

---

## Mapping

```text
1 Telegram User

=

1 BHX DeviceId
```

---

# Step 3 - Refresh Access Token

## Purpose

Lấy Access Token mới.

---

## URL

```http
POST
https://api.bachhoaxanh.com/gw/bhx-api-identity/api/v1/auth/aio/refresh-token
```

---

## Request Body

```text
EMPTY
```

---

## Request Cookies

```http
kc_device_id=<device-id>;
kc_customer_id=<customer-id>;
kc_refresh_token=<refresh-token>
```

The verified browser request also sends matching `deviceid` and `customer-id` headers, plus `username` containing the BHX phone number. The backend loads these values from the linked account and sends only the three BHX session cookies; analytics cookies from the browser are not required.

The refresh response may include `identityKey: null` and an empty `refreshToken` field. Neither is required to build the refreshed session; only a rotated `kc_refresh_token` from `Set-Cookie` replaces the stored refresh cookie.

---

## Response

```json
{
  "code": 200,

  "isSuccess": true,

  "data": {

    "accessToken": "...",

    "tokenType":
      "Bearer",

    "expiresIn": 300,

    "customerId":
        "<customer-id>"
  }
}
```

---

## Required Response Fields

```json
{
  "accessToken": "...",

  "expiresIn": 300,

  "customerId":
      "<customer-id>"
}
```

---

## Runtime Cache

```text
In-memory process cache

bhx:access-token:123456789012345678
```

TTL:

```text
Tối đa 270 seconds hoặc expiresIn nếu nhỏ hơn
```

---

# Access Token Retrieval Strategy

```text
Commerce API

↓

Check in-memory cache

↓

Access Token Exists ?

YES
 ↓
Use Token

NO
 ↓
Refresh Token

 ↓

Cache Access Token

 ↓

Use Token
```

Khi nhiều request cùng lúc cần refresh cho một tài khoản, backend cần gộp hoặc tuần tự hóa refresh theo tài khoản để tránh gọi refresh đồng thời bằng cùng một cookie.

---

# Session Data For Ecommerce Flow

Các API Ecommerce cần:

## Authentication

```json
{
  "customerId":
      "<customer-id>",

  "deviceId":
      "<stable-device-uuid>",

  "accessToken":
      "..."
}
```

---

## Refresh Context

```json
{
  "refreshTokenCiphertext":
      "encrypted kc_refresh_token"
}
```

---

## Typical Headers

```http
Authorization:
Bearer {accessToken}

customer-id:
<customer-id>

deviceid:
<stable-device-uuid>

platform:
webnew

xapikey:
<configured-xapikey>
```

---

# Login State Machine

```text
NOT_LOGGED_IN

↓

CREATE_SESSION

↓

SESSION_CREATED

↓

VERIFY_OTP

↓

AUTHENTICATED

↓

STORE_REFRESH_TOKEN

↓

READY

↓

REFRESH_ACCESS_TOKEN
(as needed)

↓

COMMERCE_APIS
```

---

# Data Required By Ecommerce Module

Sau khi Auth thành công, Ecommerce Module cần các field sau:

```json
{
  "customerId":
      "<customer-id>",

  "deviceId":
      "<stable-device-uuid>",

  "refreshTokenCiphertext":
      "...",

  "accessToken":
      "..."
}
```

Trong đó:

```text
customerId
✅ Persist

deviceId
✅ Persist

refreshTokenCiphertext
✅ Persist

accessToken
❌ Cache Only
```

---

# MVP Success Criteria

Một user chỉ cần:

```text
Login OTP một lần
```

Sau đó hệ thống có thể:

```text
Refresh Access Token

↓

Search Product

↓

Cart

↓

Checkout

↓

Payment

↓

Order
```

trong nhiều tháng mà không cần yêu cầu OTP lại.
