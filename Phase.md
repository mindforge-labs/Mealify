# BHX Meal Planning Agent - MVP

## Project Goal

Xây dựng chatbot trên Telegram Bot cho phép người dùng:

```text
Nói nhu cầu ăn uống tự nhiên
        ↓
Gợi ý món ăn
        ↓
Sinh shopping list
        ↓
Tạo giỏ hàng BHX
        ↓
Đặt hàng
        ↓
Thanh toán QR
```

Mục tiêu của MVP:

```text
Meal Suggestion
+
Shopping List
+
BHX Shopping
```

Không nhằm xây dựng hệ thống:

- Nutrition Tracking
- Budget Optimization
- Recommendation Engine
- User Memory

ở giai đoạn này.

## Decisions For Coding Phase

- Messaging platform: Telegram Bot; MVP chỉ hỗ trợ chat riêng với bot.
- AI provider: Google Gemini API, configured via `GEMINI_API_KEY`; generated meal plans use structured JSON validated by the backend.
- Agent first suggests three meal options per requested slot and waits for the user's selection. The backend builds a shopping list only from selected meals and aggregates ingredients deterministically.
- The LLM does not select meals for the user, search BHX products, modify carts, checkout, submit/cancel orders, or handle payment.
- BHX refresh cookie được backend nhận từ `Set-Cookie`, mã hóa trước khi lưu PostgreSQL và chỉ gửi lại từ backend tới BHX.
- Access token chỉ cache trong bộ nhớ của một backend instance, với TTL ngắn hơn thời hạn BHX trả về.
- Không để LLM hoặc Telegram nhận hay lưu thông tin xác thực BHX.

---

# Product Scope

## In Scope

### Meal Suggestion

Ví dụ:

```text
Tối nay ăn gì?

Gợi ý món cho 2 người

Gợi ý món dễ nấu

Gợi ý món healthy
```

---

### Shopping List Generation

Ví dụ:

```text
Tôi muốn nấu lẩu bò
```

↓

```text
Thịt bò
Rau cải
Nấm
Đậu hũ
Mì
```

---

### BHX Shopping

Ví dụ:

```text
Mua nguyên liệu này
```

↓

```text
Search Product
Add Cart
```

---

### Cart Management

```text
Thêm sản phẩm

Cập nhật số lượng

Xoá sản phẩm

Xem giỏ hàng
```

---

### Checkout

```text
Chọn thời gian giao hàng

Đặt hàng

Thanh toán QR

Huỷ đơn
```

---

## Out Of Scope

Không triển khai trong MVP:

```text
❌ Nutrition Analysis

❌ Calorie Calculation

❌ Budget Optimization

❌ Personalized Recommendations

❌ Long-term User Memory

❌ Order History

❌ Reorder Previous Orders

❌ Multi-vendor Marketplace

❌ Loyalty Programs

❌ Voucher Optimization

❌ Promotion Engine
```

---

# High Level User Journey

```text
User
↓
Meal Suggestion
↓
Shopping List
↓
Confirm Shopping
↓
BHX Cart
↓
Checkout
↓
Payment QR
↓
Order Created
```

---

# System Architecture

```text
Telegram Bot
  ↓
Conversation Service
  ↓
Agent Layer
  ↓
Commerce Workflow Engine
  ↓
BHX Adapter
  ↓
BHX APIs
```

---

# Agent Responsibilities

Agent chỉ chịu trách nhiệm:

```text
Hiểu ngôn ngữ tự nhiên

Gợi ý ba lựa chọn món cho mỗi bữa được yêu cầu

Trả danh sách nguyên liệu riêng cho từng lựa chọn
```

System instruction yêu cầu agent:

```text
Chỉ tạo lựa chọn món ăn và nguyên liệu.
Luôn trả nội dung hướng tới người dùng bằng tiếng Việt tự nhiên.
Ưu tiên món gia đình Việt Nam thường ngày, nguyên liệu quen thuộc và dễ tìm.
Không tự chọn món thay user.
Không gộp nguyên liệu giữa các lựa chọn.
Không khẳng định đã tìm trong catalog, giá hoặc tồn kho BHX.
Không gọi tool hoặc thực hiện hành động cart/checkout/order/payment.
Trả JSON theo schema để backend kiểm tra.
```

Sau khi user chọn tối đa một món cho mỗi slot (có thể bỏ qua slot), backend mới gộp nguyên liệu của các món đã chọn thành shopping list. User có thể kiểm tra và chọn item trước khi shopping workflow tìm sản phẩm BHX.

## MVP Agent Flow

### Flow 1 - Suggest meals and let the user choose

```text
User: Tối nay ăn gì? Gợi ý món dễ nấu cho 2 người.
```

↓

```text
Agent: đưa ra ba lựa chọn cho bữa tối, mỗi lựa chọn có mô tả và nguyên liệu riêng.
Telegram: hiển thị nút chọn món; user có thể chọn một món hoặc yêu cầu gợi ý lại.
```

### Flow 2 - Build a shopping list from selected meals

```text
User: chọn món số 2
```

↓

```json
{
  "selectedMeals": ["dinner-2"],
  "shoppingList": [
    { "name": "Thịt gà", "quantity": 500, "unit": "g" },
    { "name": "Khoai tây", "quantity": 2, "unit": "củ" }
  ]
}
```

Backend chỉ tổng hợp nguyên liệu từ lựa chọn đã xác nhận; danh sách được gửi lại để user chọn item muốn mua trước khi tạo cart.

---

# Workflow Engine Responsibilities

Workflow Engine chịu trách nhiệm:

```text
Tìm sản phẩm BHX

Tạo giỏ hàng

Cập nhật giỏ hàng

Checkout

Thanh toán

Đặt hàng
```

Workflow Engine là nơi quyết định nghiệp vụ.

Không để AI tự gọi:

```text
Submit Order

Cancel Order
```

---

## Flow 3 - Create BHX Cart

User:

```text
Mua nguyên liệu này
```

↓

Workflow:

```text
Search Product
↓
Add Cart
```

↓

Bot:

```text
Đã thêm nguyên liệu vào giỏ hàng.
```

---

## Flow 4 - Cart Management

User:

```text
Thêm 2 hộp trứng
```

↓

Add Cart

---

User:

```text
Tăng trứng lên 5 hộp
```

↓

Update Quantity

---

User:

```text
Bỏ trứng khỏi giỏ
```

↓

Remove Item

---

User:

```text
Xem giỏ hàng
```

↓

Get Cart

---

## Flow 5 - Checkout

User:

```text
Đặt hàng
```

↓
Validate Cart
↓
Select Delivery
↓
Submit Order
↓
Generate QR
↓
Send QR

---

## Flow 6 - Payment

User:

```text
Tôi đã thanh toán
```

↓
Check Payment
↓
Success

---

# Intent List

Agent chỉ cần hỗ trợ các intent sau:

```text
MEAL_SUGGESTION

GENERATE_SHOPPING_LIST

ADD_PRODUCT

UPDATE_QUANTITY

REMOVE_PRODUCT

VIEW_CART

CHECKOUT

SUBMIT_ORDER

CHECK_PAYMENT

CANCEL_ORDER
```

---

# Backend Modules

## Telegram Module

```text
Receive Message

Send Message
```

---

## Agent Module

```text
Intent Extraction

Meal Suggestion

Shopping List Generation
```

---

## Conversation Module

```text
User Session

Conversation Context
```

---

## BHX Module

```text
Authentication

Search Product

Cart

Checkout

Order
```

---

## Payment Module

```text
Generate QR

Check Payment

Cancel Order
```

---

# Commerce Workflow

```text
Search Product
↓
Add To Cart
↓
Validate Cart
↓
Select Delivery
↓
Submit Order
↓
Generate QR
↓
Check Payment
```

---

# MVP Success Criteria

Người dùng có thể hoàn thành toàn bộ hành trình:

```text
"Tối nay ăn lẩu bò"
↓
Shopping List được sinh ra
↓
"Mua luôn"
↓
BHX Cart được tạo
↓
Đặt hàng
↓
QR thanh toán
↓
Đơn hàng thành công
```

MVP được xem là thành công khi flow trên hoạt động end-to-end ổn định.
