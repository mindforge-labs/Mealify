# BHX Meal Planning Agent - MVP Architecture (Contest Edition)

## Vision

Xây dựng chatbot AI trên Telegram có thể:

```text
Nhu cầu ăn uống
        ↓
Meal Planning
        ↓
Shopping List
        ↓
BHX Cart
        ↓
Checkout
        ↓
QR Payment
```

Ví dụ:

```text
User:
Lên thực đơn healthy cho 2 người hôm nay.
↓
Agent:
Đề xuất menu sáng / trưa / tối.
↓
Sinh shopping list.
↓
User:
Mua luôn.
↓
Tạo giỏ hàng BHX.
↓
Đặt hàng.
↓
QR thanh toán.
```

---

# MVP Scope

## In Scope

### Authentication

```text
OTP Login

Refresh Token

Session Management
```

### Meal Planning

```text
Single Dish

Single Meal

One Day Meal Plan
```

Ví dụ:

```text
Ăn gì tối nay?
↓
1 bữa tối
```

hoặc

```text
Meal plan 1 ngày
```

---

### Shopping List Generation

Ví dụ:

```text
Meal Plan
↓
Ingredients
↓
Aggregated Shopping List
```

---

### Commerce

```text
Search Product

Add To Cart

Update Quantity

Remove Product

Checkout

Payment QR

Cancel Order
```

---

## Out of Scope

```text
❌ Nutrition Analysis

❌ Calories Tracking

❌ Long-term Memory

❌ Recommendation Engine

❌ Personalization Engine

❌ Order History

❌ Reorder

❌ Budget Optimization

❌ Multi Day Planning

❌ Multi Week Planning

❌ Vendor Comparison
```

---

# System Architecture

```text
Telegram Bot
    ↓
Telegram Module
    ↓
Agent Orchestrator
    ↓
Meal Planning Engine
    ↓
Commerce Workflow Engine
    ↓
BHX Adapter
    ↓
BHX APIs
```

---

# Module Responsibilities

## Telegram Module

Responsibilities:

```text
Receive Messages

Send Text

Send QR Image
```

---

## Agent Module

Responsibilities:

```text
Intent Detection

Meal Planning

Shopping List Generation
```

LLM chỉ xử lý:

```text
Natural Language

Meal Planning

Shopping List
```

Gemini trả ba lựa chọn món gia đình Việt Nam thường ngày cho mỗi meal slot được yêu cầu, kèm tên món, mô tả và nguyên liệu bằng tiếng Việt; response tuân theo JSON schema và system instruction. Backend kiểm tra schema, lưu các lựa chọn ở trạng thái chờ user; chỉ sau khi user chọn tối đa một món cho mỗi slot, backend mới gộp nguyên liệu của các món đã chọn và lưu shopping list vào conversation context. Gemini không có tool gọi BHX hay thao tác cart/order.

Không xử lý:

```text
Submit Order

Cancel Order
```

---

## Commerce Workflow Engine

Responsibilities:

```text
Build Cart

Manage Cart

Checkout

Payment

Order
```

Deterministic Flow.

Không phụ thuộc vào suy luận của LLM.

---

## BHX Adapter

Responsibilities:

```text
Authentication APIs

Cart APIs

Order APIs

Payment APIs
```

Lớp duy nhất được phép gọi BHX.

---

# Database Design

Contest MVP chỉ sử dụng:

```text
2 bảng chính
```

---

# Table 1 - bhx_account

Purpose:

```text
Liên kết User Telegram
với User BHX
```

---

## Schema

```sql
CREATE TABLE bhx_account (
    telegram_user_id VARCHAR(32) PRIMARY KEY,
    phone_number VARCHAR(20),
    customer_id VARCHAR(50),
    device_id VARCHAR(100),
    refresh_token_ciphertext TEXT,
    identity_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

`refresh_token_ciphertext` chứa refresh cookie được mã hóa bằng AES-256-GCM ở backend. Dùng IV ngẫu nhiên cho mỗi lần mã hóa; khóa 32 byte lấy từ secret của môi trường deploy, không lưu trong database.

## Fields

### telegram_user_id

Ví dụ:

```text
123456789012345678
```

Dùng Telegram user ID để map người dùng Telegram với tài khoản BHX. MVP chỉ cho phép đăng nhập và mua hàng trong chat riêng với bot.

---

### customer_id

Ví dụ:

```text
1097069892
```

Dùng trong hầu hết API Ecommerce.

---

### device_id

Ví dụ:

```text
3dcfc0ca-6c1f-4b5a-92a4-267fc77be239
```

Quan trọng.

BHX có bind session với DeviceId.

Không được tự generate lại sau login.

---

### refresh_token_ciphertext

Lấy từ:

```http
Set-Cookie

kc_refresh_token
```

Đây là giá trị quan trọng nhất của auth flow.

---

### identity_key

Trả về từ:

```http
/verify
```

Hiện chưa dùng trong commerce.

Lưu để tương thích tương lai.

---

# Table 2 - conversation_session

Purpose:

```text
Lưu trạng thái agent
và business context hiện tại
```

---

## Schema

```sql
CREATE TABLE conversation_session (
    telegram_user_id VARCHAR(32) PRIMARY KEY,
    state VARCHAR(50) NOT NULL DEFAULT 'NOT_LOGGED_IN',
    context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

# Context Structure

Ví dụ:

```json
{
  "mealPlan": {
    "scope": "one_day",
    "people": 2,
    "meals": {
      "breakfast": [
        "Bánh mì trứng"
      ],
      "lunch": [
        "Ức gà áp chảo"
      ],
      "dinner": [
        "Cá hồi áp chảo",
        "Salad"
      ]
    }
  },

  "shoppingList": [
    {
      "ingredient": "trứng",
      "quantity": "4 quả"
    },
    {
      "ingredient": "ức gà",
      "quantity": "500g"
    }
  ],

  "cartId":
    "4ac182b9-bce5-4dd4-b479-483362f9afb8",

  "orderId":
    127475329499,

  "tokenReview":
    "ACEE1C4D8E21434EDB7BB9080A546FBD",

  "customerDemand":
    "03CD26127975116E60B9"
}
```

---

# Meal Plan Model

## Scope Types

### Single Dish

```json
{
  "scope": "dish",

  "dishes": [
    "Lẩu bò"
  ]
}
```

---

### Single Meal

```json
{
  "scope": "meal",

  "mealType": "dinner",

  "dishes": [
    "Lẩu bò",
    "Rau sống"
  ]
}
```

---

### One Day

```json
{
  "scope": "one_day",

  "people": 2,

  "meals": {
    "breakfast": [],
    "lunch": [],
    "dinner": []
  }
}
```

---

# Conversation and Workflow State

---

# State Flow

```text
NOT_LOGGED_IN
    ↓
LOGIN_PENDING
    ↓
IDLE

Agent context (`contextJson.agent.state`):
IDLE → AWAITING_MEAL_SELECTION → SHOPPING_LIST_READY

Commerce context:
LOCATION_READY → CART_READY → CART_VALIDATED → DELIVERY_SLOT_SELECTED
    → AWAITING_ORDER_CONFIRMATION → ORDER_CREATED → PAYMENT_PENDING → COMPLETED
```

---

# State Definitions

## NOT_LOGGED_IN

Chưa login BHX.

Allowed:

```text
Meal Suggestion

Meal Planning

Shopping List
```

Blocked:

```text
Cart

Checkout

Order
```

---

## LOGIN_PENDING

Đang chờ nhập OTP.

Context:

```json
{
  "phoneNumber": "...",

  "sessionId": "...",

  "expiresIn": 120
}
```

---

## IDLE

Không có workflow active.

User có thể:

```text
Hỏi món ăn

Yêu cầu meal plan
```

---

## AWAITING_MEAL_SELECTION

Đã lưu các lựa chọn Gemini; đang chờ user chọn tối đa một món cho mỗi slot. User có thể bỏ qua slot.

Context:

```json
{
  "suggestionId": "...",
  "date": "YYYY-MM-DD",
  "servings": 2,
  "mealSlots": ["dinner"],
  "suggestions": [
    {
      "optionId": "dinner-1",
      "slot": "dinner",
      "dishName": "...",
      "ingredients": []
    }
  ]
}
```

---

Allowed:

```text
Select one option per meal slot

Request new suggestions
```

---

## SHOPPING_LIST_READY

Đã tạo shopping list chỉ từ các món user đã chọn.

Context:

```json
{
  "shoppingList": []
}
```

---

Allowed:

```text
Select shopping items to buy

Pass confirmed items to the commerce workflow
```

---

## CART_READY

Đã tạo giỏ hàng BHX.

Context:

```json
{
  "cartId": "...",

  "items": []
}
```

---

Allowed:

```text
View Cart

Update Quantity

Remove Product

Checkout
```

---

## ORDER_CREATED

Đã submit order.

Context:

```json
{
  "orderId": 127475329499,

  "tokenReview": "...",

  "customerDemand": "..."
}
```

---

Allowed:

```text
Generate QR

Cancel Order
```

---

## PAYMENT_PENDING

Đã sinh QR.

Allowed:

```text
Check Payment

Cancel Order
```

---

## COMPLETED

Thanh toán thành công.

Context reset:

```json
{}
```

---

# Memory Strategy

Không dùng:

```text
Vector DB

Embeddings

RAG

LangGraph Memory Checkpoints
```

---

Agent chỉ có:

```text
Latest Messages

Current State

Context JSON
```

---

# LLM Context

Mỗi request tới LLM gồm:

## System Prompt

```text
Bạn là trợ lý meal planning.
```

---

## Current State

Ví dụ:

```json
{
  "state":
    "SHOPPING_LIST_READY"
}
```

---

## Context

Ví dụ:

```json
{
  "mealPlan": {...},

  "shoppingList": [...]
}
```

---

## Recent Conversation

Ví dụ:

```text
User:
Lên meal plan healthy.

Assistant:
...

User:
Mua luôn.
```

---

# Commerce Workflow

```text
Meal Plan
↓
Generate Shopping List
↓
Confirm Purchase
↓
Search Products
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

# Runtime Rule

LLM quyết định:

```text
Meal Plan

Shopping List

Intent
```

Backend quyết định:

```text
Cart

Checkout

Payment

Order
```

---

# MVP Demo Success

User có thể hoàn thành:

```text
Lên thực đơn healthy cho 2 người hôm nay
↓
Nhận meal plan
↓
Nhận shopping list
↓
Mua luôn
↓
BHX Cart
↓
Đặt hàng
↓
QR Payment
↓
Thanh toán thành công
```

với:

```text
2 database tables

bhx_account

conversation_session
```

và một workflow engine đơn giản.
