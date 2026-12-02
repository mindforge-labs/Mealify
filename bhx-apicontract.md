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

# Common Session Data

Sau khi login thành công cần lưu:

```json
{
  "customerId": "1097069892",

  "deviceId": "3dcfc0ca-6c1f-4b5a-92a4-267fc77be239",

  "provinceId": 1020,

  "wardId": 101463,

  "storeId": 14493
}
```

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
  "CartId": "...",

  "Cart": {
    "ListCartItemBuy": [
      {
        "GuildId": "...",

        "Id": 228775,

        "QuantityInCart": 2
      }
    ]
  }
}
```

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

  "storeId": 14493,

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
  "MessageValidate": "",

  "MessageBill": "",

  "isBillPromotion": false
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

# Required Persisted State

## User Session

```json
{
  "customerId": "...",

  "deviceId": "...",

  "refreshTokenCiphertext": "...",

  "provinceId": 1020,

  "wardId": 101463,

  "storeId": 14493
}
```

`refreshTokenCiphertext` là giá trị refresh cookie được mã hóa khi lưu trong PostgreSQL. Backend giải mã trong bộ nhớ để gửi cookie tới BHX; không gửi giá trị này cho Telegram hoặc LLM.

---

## Address Context

```json
{
  "addressId": 112385839,

  "address":
      "51 Nguyễn Minh Châu",

  "provinceId": 1020,

  "wardId": 101463,

  "lat": 16.018602,

  "lng": 108.255500
}
```

---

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

| Domain | Status |
| ---------- | ---------- |
| Login | ✅ |
| Refresh Token | ✅ |
| Product Search | ✅ |
| Address Creation | ✅ |
| Address Geocoding | ✅ |
| Recommended Store | ✅ |
| Set Cart Location | ✅ |
| Cart CRUD | ✅ |
| View Cart | ✅ |
| Validate Cart | ✅ |
| Delivery Method | ✅ |
| Delivery Slot Discovery | ✅ |
| Submit Order | ✅ |
| Payment QR | ✅ |
| Payment Status | ✅ |
| Cancel Order | ✅ |

Mức độ hoàn thiện hiện tại: **95-98% cho MVP và đủ để triển khai flow mua hàng BHX end-to-end bằng AI Agent/Chatbot.**

Các giá trị trên đủ để thực hiện toàn bộ flow đặt hàng, thanh toán và huỷ đơn trong MVP.
