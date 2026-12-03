# BHX Commerce API Reference (MVP)

## Purpose

Tài liệu này mô tả các API BHX cần thiết để triển khai luồng mua hàng end-to-end cho MVP AI Agent / Chatbot.

## Scope

```text
Address Management

Store Resolution

Product Search

Cart Management

Checkout

Payment

Order

Cancel Order
```

## Out Of Scope

```text
Order History

Order Detail

Voucher Management

Promotion Management

Customer Loyalty

Recommendation Engine
```

---

# Shared Context

## Required Headers

Hầu hết API yêu cầu:

```http
Authorization: Bearer {accessToken}

customer-id: {customerId}

deviceid: {deviceId}

platform: webnew

xapikey: bhx-api-core-2022
```

---

# Account And Location Data

Thông tin tài khoản BHX gắn lâu dài với Telegram user:

```json
{
  "customerId": "...",

  "deviceId": "...",

  "preferredAddressId": null
}
```

`preferredAddressId` là lựa chọn mặc định tùy chọn, tham chiếu một địa chỉ BHX đã lưu. Không lưu `storeId` mặc định ở đây vì cửa hàng phụ thuộc địa chỉ và cart/location hiện tại.

## Location Catalog (Observed)

### URL

```http
GET /gw/LocationV3/GetFull
```

### Response Shape

```ts
{
  code: number;
  data: {
    provinces: Array<{
      id: number;
      name: string;
      mergedProvinceNameList?: string;
      wards: Array<{
        id: number;
        name: string;
        mergedWardNameList?: string;
        storeInfos: Array<{
          id: number;
          isStoreVirtual: boolean;
        }>;
      }>;
    }>;
    version: string;
    storesOff: number[];
  };
}
```

### Mapping And Use

- `provinces[].id` → `provinceId`.
- `provinces[].wards[].id` → `wardId`.
- `wards[].storeInfos[].id` → a store associated with that ward; treat as candidate data, not proof that it is the nearest or currently recommended store.
- `mergedProvinceNameList` and `mergedWardNameList` can support name/alias matching in chat. Display the canonical `name` and ask the user to confirm ambiguous matches.
- For an address with coordinates, continue calling `GetRecommandStores` to obtain store names and distances, then bind the selected store with `SetCartByLocation`.
- This endpoint returns a region catalog. It does not geocode a street address or create a profile address. The response was observed in the browser; backend adapter integration and live validation are pending.

The catalog is shared data, not per-user state. Fetch/cache it at the application layer (using the response `version` if validated); do not duplicate the full province/ward tree into every user's account row.

---

# Address Management

---

## 1. Convert Address To LatLng

### Purpose

Chuẩn hóa địa chỉ người dùng nhập.

---

### URL

```http
GET

/gw/LocationV3/GetLatLngByAddress
```

---

### Query

```http
address=51 Nguyễn Minh Châu

provinceId=1020

wardId=101463
```

---

### Response

```json
{
  "lat": 16.018602,

  "lng": 108.255500
}
```

---

## 2. Create Delivery Address

### Purpose

Tạo địa chỉ giao hàng BHX.

---

### URL

```http
POST

/gw/bhx-api-identity/api/v1/profile/create-address-receiver
```

---

### Request

```json
{
  "address": "51 Nguyễn Minh Châu",

  "countryId": "2",

  "provinceId": 1020,

  "districtId": 0,

  "wardId": 101463,

  "lat": "16.018602",

  "lng": "108.255500"
}
```

---

### Response

```json
{
  "addressId": 112385839,

  "entityId": 112385839
}
```

---

### Persist

```json
{
  "addressId": 112385839
}
```

---

## 3. Recommend Store

### Purpose

Tìm BHX phù hợp nhất với địa chỉ giao hàng.

---

### URL

```http
GET

/gw/cart/api/OrderV2/GetRecommandStores
```

---

### Query

```http
lat=16.018602

lng=108.255500

cartId=...

provinceId=1020

wardId=101463
```

---

### Response

```json
[
  {
    "StoreId": 14493,

    "StoreName": "BHX 76 Bùi Tá Hán",

    "Distance": 2.454
  }
]
```

---

### Rule

```text
Chọn store gần nhất.
```

---

## 4. Set Cart Location

### Purpose

Bind cart vào địa chỉ giao hàng mới.

---

### URL

```http
POST

/gw/cart/api/OrderV2/SetCartByLocation
```

---

### Request

```json
{
  "data": {
    "cartId": "...",

    "OldStore": 14493,

    "lat": 16.018602,

    "long": 108.255500,

    "wardId": 101463
  },

  "districtId": 10020,

  "isNewModel": true,

  "provinceId": 1020,

  "storeId": 14493,

  "wardId": 101463
}
```

---

### Response

Trả về Checkout Context mới.

---

---

### Observed Field Notes

The latest browser capture includes top-level `districtId` and `isNewModel: true`, in addition to the fields above. The current TypeScript request contract does not yet model these two fields; reconcile them with a sanitized live request/response before changing the adapter.

`OldStore` represents the cart's previous/current store context in the captured request. Do not assume it is always the newly recommended `storeId`; the source should be confirmed from the active location cookies or cart context. The chat UX should not ask users to type this internal ID.

---

## 5. Get Full Profile

### Purpose

Lấy thông tin khách hàng hiện tại và danh sách địa chỉ đã lưu.

---

### URL

```http
GET

/gw/bhx-api-identity/api/v1/profile/full-profile
```

---

### Response

```json
{
  "fullName":"Nguyễn Mạnh Dưỡng",

  "phoneNumber":"0348018758",

  "addressReceiver":[
    {
      "addressId":112385839,

      "address":"51 Nguyễn Minh Châu",

      "provinceId":1020,

      "wardId":101463,

      "lat":"16.01860237121582",

      "lng":"108.25550079345703"
    }
  ]
}
```

---

### Important Fields

```json
{
  "fullName":"Nguyễn Mạnh Dưỡng",

  "phoneNumber":"0348018758",

  "addressReceiver":[]
}
```

---

### Address Object

```json
{
  "addressId":112385839,

  "address":"51 Nguyễn Minh Châu",

  "provinceId":1020,

  "wardId":101463,

  "provinceName":"Thành phố Đà Nẵng",

  "wardName":"Phường Ngũ Hành Sơn",

  "lat":"16.01860237121582",

  "lng":"108.25550079345703"
}
```

---

### Agent Usage

```text
Login
↓
Get Full Profile
↓
Lấy danh sách địa chỉ đã lưu
↓
Cho người dùng chọn

hoặc

Tạo địa chỉ mới
```

---

### Example UI

```text
Bạn muốn giao tới đâu?

1. 51 Nguyễn Minh Châu

2. 59 Nguyễn Minh Châu

3. 53 Nguyễn Minh Châu

4. Địa chỉ mới
```

# Product Search

---

## Search Product

### Purpose

Tìm sản phẩm từ từ khóa.

---

### URL

```http
POST

/gw/search/v2/DataSearch
```

---

### Request

```json
{
  "keywords": "trứng gà",

  "provinceId": 1020,

  "storeId": 14493,

  "wardId": 101463,

  "pageIndex": 0,

  "pageSize": 10,

  "userId": 1097069892
}
```

---

### Response

```json
[
  {
    "productId": 228775,

    "name":
      "Trứng gà hộp 10 quả",

    "productType": 0,

    "scenario": 4,

    "price": 28000
  }
]
```

---

### Important

```text
productType

scenario
```

phải lấy từ Search API.

Không hardcode.

---

# Cart Management

---

## Add To Cart

### URL

```http
POST

/gw/cart/api/OrderV2/Add
```

---

### Request

```json
{
  "provinceId": 1020,

  "wardId": 101463,

  "districtId": 0,

  "storeId": 14493,

  "cartId":
    "4ac182b9-bce5-4dd4-b479-483362f9afb8",

  "productId": 228775,

  "quantity": 2,

  "productType": 0,

  "scenario": 4,

  "preDateBuy": "",

  "listPromotion": []
}
```

---

### Required

```json
{
  "cartId": "...",

  "productId": 228775,

  "quantity": 2
}
```

---

### Response

```json
{
  "HttpCode": 200,
  "ResultCode": 0,
  "Message": "Lấy data thành công",
  "Value": {
    "CartId": "...",
    "Cart": [
      {
        "Title": "Đơn có sẵn, giao ngay",
        "ListCartItemBuy": [
          {
            "GuildId": "...",
            "Id": 228775,
            "Name": "Thịt heo xay C.P túi 100g",
            "Price": 14000,
            "QuantityInCart": 1
          }
        ]
      }
    ]
  }
}
```

---

### Observation

The captured Add request already contains a non-empty `cartId`, and the response
returns the same ID. The user confirmed that this value comes from the user's
`bhxcid` cookie. Add uses the cookie value; it is not the cart bootstrap
operation. The server-side auth response still needs live verification to
confirm it returns `Set-Cookie: bhxcid=...`.

The adapter normalizes `Value.Cart[]` into the internal cart-line collection.

---

### Persist

```json
{
  "CartId": "...",

  "GuildId": "..."
}
```

---

## Update Cart Item

### URL

```http
POST

/gw/cart/api/OrderV2/UpdateCartItem
```

---

### Request

```json
{
  "cartId": "...",

  "guid": "...",

  "quantity": 5
}
```

---

### Response

```json
{
  "QuantityInCart": 5
}
```

---

## Remove Cart Item

### URL

```http
POST

/gw/cart/api/OrderV2/Remove
```

---

### Request

```json
{
  "data": {

    "cartId": "...",

    "guid": "...",

    "productId": 228775
  }
}
```

---

### Response

Trả cart mới.

---

## View Cart

### Purpose

Đọc trạng thái giỏ hàng hiện tại.

---

### URL

```http
POST

/gw/cart/api/OrderV2/getAfter
```

---

### Request

```json
{
  "provinceId": 1020,

  "wardId": 101463,

  "storeId": 14493,

  "data": {
    "cartId": "..."
  }
}
```

---

### Response

```json
{
  "GroupSOStep2InCart": {

     "ListCartItemBuy": []
  },

  "CartTotal": {

     "Total": 120000,

     "SumTotal": 120000
  }
}
```

---

### Important

```json
{
  "ListCartItemBuy": [],

  "CartTotal": {}
}
```

---

## Validate Cart

### URL

```http
POST

/gw/cart/api/OrderV2/validateCart
```

---

### Request

```json
{
  "provinceId": 1020,

  "wardId": 101463,

  "districtId": 0,

  "storeId": 14493,

  "token": "",

  "us": "customer phone number",

  "data": {

    "cartId": "...",

    "wardId": 101463
  }
}
```

---

### Response

```json
{
  "HttpCode": 200,
  "ResultCode": 0,
  "Message": "Validate thành công",
  "Value": {
    "MessageValidate": "",
    "MessageBill": "",
    "isBillPromotion": false
  }
}
```

---

### Success

```json
{
  "MessageValidate": ""
}
```

---

# Delivery Management

---

## Select Delivery Method

### Purpose

Chọn kiểu giao hàng.

---

### URL

```http
POST

/gw/cart/api/OrderV2/SelectDeliveryMethod
```

---

### Request

```json
{
  "data": {

    "cartId": "...",

    "method": 0,

    "wardId": 101463
  }
}
```

---

### Notes

```text
method = 0

Delivery
```

```text
method = 1

Pickup / Fast Flow
```

(cần verify thêm)

---

## Get Delivery Slots

### Source

Response từ:

```http
SetCartByLocation
```

hoặc

```http
getAfter
```

---

### Path

```json
GroupDelivery.ListDeliveryTimeline
```

---

### Response

```json
[
  {
     "Id": 14,

     "Text":
       "Từ 18h00 - 19h00",

     "ShippingCost": 15000,

     "DeliveryTypeValue":
       "delivery_fee_30m"
  }
]
```

---

### Delivery Types

```text
delivery_fee_fast

Giao siêu tốc
```

```text
delivery_fee_24h

Giao tiết kiệm
```

```text
delivery_fee_4h

Khung 4h
```

```text
delivery_fee_30m

Khung 1h
```

---

### Mapping

```json
{
   "timeSelectId":
      14
}
```

---

### Agent Display Example

```text
1. Giao siêu tốc (60 phút)

2. Giao tiết kiệm (24h)

3. 18h00 - 19h00

4. 19h00 - 20h00
```

---

# Submit Order

---

## URL

```http
POST

/gw/cart/api/OrderV2/Submit
```

---

## Request

```json
{
  "provinceId": 1020,

  "wardId": 101463,

  "storeId": 14493,

  "data": {

    "CustomerName":
       "Nguyen Van A",

    "CustomerPhone":
       "0901234567",

    "CartId":
       "4ac182b9-bce5-4dd4-b479-483362f9afb8",

    "AddressSubmit": {

        "ShipAddressId":
            112385839
    },

    "PaymentSubmit": {

        "PaymentTypeCustomer":
            25
    },

    "timeSelectId":
         14
  }
}
```

---

## Payment Types

```text
25 = QR Bank Transfer
```

---

## Response

```json
{
  "OrderId":
      127475329499,

  "TokenReview":
      "ACEE1C4D8E21434EDB7BB9080A546FBD",

  "CustomerDemand":
      "03CD26127975116E60B9"
}
```

---

## Persist

```json
{
  "orderId":
      127475329499,

  "tokenReview":
      "ACEE1C4D8E21434EDB7BB9080A546FBD",

  "customerDemand":
      "03CD26127975116E60B9"
}
```

---

# Payment

---

## Generate QR

### URL

```http
POST

/gw/Payment/GetInfoSaleTransferOnline
```

---

### Request

```json
{
  "crmSaleOrderID":
      "127475329499",

  "CustomerDemand":
      "03CD26127975116E60B9",

  "wardId":
      101463
}
```

---

### Response

```json
{
  "bankName":
     "TPBank",

  "bankAccount":
     "93939494333",

  "syntax":
     "D471RH",

  "qrCodeData":
     "base64_png"
}
```

---

### Notes

```text
qrCodeData

=
Base64 PNG
```

Phải decode thành image.

---

## Check Payment

### URL

```http
GET

/gw/Payment/CheckStatusPayment
```

---

### Request

```http
?crmSaleOrderID=127475329499

&CustomerDemand=03CD26127975116E60B9

&wardId=101463
```

---

### Response

```json
{
  "code": 200,

  "isSuccess": true
}
```

---

### Success

```json
{
  "isSuccess": true
}
```

---

# Cancel Order

---

## URL

```http
POST

/gw/Order/v2/CancelOrder
```

---

### Request

```json
{
  "saleOrderId":
      127475329499,

  "phoneOrder":
      "0348018758",

  "tokenOrder":
      "ACEE1C4D8E21434EDB7BB9080A546FBD",

  "demandId":
      "03CD26127975116E60B9",

  "wardId":
      101463
}
```

---

### Response

```json
{
  "isSuccess": true
}
```

---

# Commerce Workflow (FINAL)

```text
User Address

↓

GetLatLngByAddress

↓

CreateAddressReceiver

↓

GetRecommandStores

↓

SetCartByLocation

↓

Search Product

↓

Add To Cart

↓

Update / Remove

↓

Get Cart

↓

Validate Cart

↓

Select Delivery Method

↓

Get Delivery Slots

↓

Submit Order

↓

Generate QR

↓

Check Payment

↓

Completed

↓

Cancel Order (optional)
```

---

# Persistence Contract

There is no standalone `User` model today. `BhxAccount` is keyed by
`telegramUserId`; `ConversationSession.contextJson` is JSONB and holds the
commerce workflow context.

## Stable Account Preference

Proposed optional preference:

```json
{
  "preferredAddressId": null
}
```

Persist `preferredAddressId` on `BhxAccount` only after the user selects a
saved BHX address. If this preference must survive sessions, add a nullable
column and migration. On use, re-fetch the address from BHX profile rather than
treating cached province/ward values as authoritative; the address can be
changed or deleted on BHX.

## Cart-Bound Location Context

Keep the resolved location with the active commerce workflow in
`ConversationSession.contextJson.commerce`:

```json
{
  "workflowState": "LOCATION_READY",
  "address": {
    "addressId": 0,
    "provinceId": 0,
    "districtId": 0,
    "wardId": 0,
    "lat": 0,
    "lng": 0
  },
  "storeId": 0
}
```

The numeric values above are placeholders. `provinceId`, `wardId`, coordinates,
and `storeId` are the resolved context for Search/Add and should be refreshed
when the selected address or cart changes. The catalog returned by
`LocationV3/GetFull` is shared reference data; do not store its full response
per user. After OTP creates a new `bhxcid`, re-bind the preferred address to the
new cart before Search.

`cartIdCiphertext` remains encrypted on `BhxAccount`; do not store auth tokens
or cookies in Telegram messages or LLM context.

## Cart Context

```json
{
  "cartId": "...",

  "storeId": 14493,

  "items": [
    {
      "productId": 228775,

      "guid": "..."
    }
  ]
}
```

---

## Delivery Context

```json
{
  "deliveryMethod": 0,

  "timeSelectId": 14,

  "deliveryText":
      "18h00 - 19h00",

  "shippingFee": 15000
}
```

---

## Order Context

```json
{
  "orderId":
      127475329499,

  "tokenReview":
      "ACEE1C4D8E21434EDB7BB9080A546FBD",

  "customerDemand":
      "03CD26127975116E60B9"
}
```

---

# Reverse Engineering Status

| Domain | Evidence / implementation status |
| ---------- | ---------- |
| Login and refresh | Live-tested through the server/Telegram flow |
| Full profile and saved addresses | Live-tested; profile response contains address and region IDs |
| `LocationV3/GetFull` | Browser request/response observed; backend adapter not implemented |
| Recommended store and Set Cart Location | Adapter and mock tests exist; live response/request validation pending |
| Product Search, Add, Validate | Adapter and mock tests exist; live commerce validation pending |
| Address creation and geocoding | Contract notes exist; HTTP implementation and live verification pending |
| Cart CRUD/view, delivery, submit, payment, cancellation | Not yet end-to-end verified; implementation status is tracked in `project-tracking.md` |

This contract is a record of observed request shapes and implementation
assumptions, not a claim that the full BHX checkout flow is live-ready.
