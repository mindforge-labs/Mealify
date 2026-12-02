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

Hiểu ý định người dùng

Gợi ý món ăn

Sinh shopping list
```

Ví dụ:

Input

```text
Tối nay ăn lẩu bò
```

Output

```json
{
  "intent": "GENERATE_SHOPPING_LIST",
  "dish": "lẩu bò"
}
```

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

# MVP Agent Flow

## Flow 1 - Meal Suggestion

User:

```text
Tối nay ăn gì?
```

↓

Agent:

```text
Lẩu bò

Canh chua cá

Gà nướng rau củ
```

---

## Flow 2 - Shopping List

User:

```text
Nấu lẩu bò
```

↓

Agent:

```text
Shopping List

- Thịt bò
- Rau cải
- Nấm
- Đậu hũ
- Mì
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
