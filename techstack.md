# BHX Meal Planning Agent - Technology Stack & Technical Requirements

## Project Overview

### Goal

Xây dựng chatbot AI giúp người dùng:

```text
Chat tự nhiên

↓

Meal Planning

↓

Shopping List

↓

Tạo giỏ hàng BHX

↓

Đặt hàng

↓

Thanh toán QR
```

---

### Contest Scope

Ưu tiên:

```text
Demo nhanh

Dễ triển khai

Dễ phát triển

Không over-engineering
```

Không tối ưu:

```text
Microservices

High Scale

Enterprise Architecture
```

---

# Recommended Technology Stack

## Backend

### Recommended

```text
NestJS
```

Version:

```text
NestJS 11+
```

Language:

```text
Typescript
```

---

### Why NestJS

Phù hợp vì:

```text
Fast Development

Strong AI Ecosystem

Provider-agnostic AI API integration

Good Module Structure

Simple Deployment
```

Workflow MVP:

```text
Agent

Commerce

BHX Adapter

Telegram Bot Integration
```

rất phù hợp với NestJS.

---

# Database

## Recommended

```text
PostgreSQL
```

Version:

```text
15+
```

---

### Why PostgreSQL

Cần:

```text
Session Storage

BHX Account Storage

Agent Context Storage
```

Hỗ trợ:

```text
JSONB
```

rất phù hợp cho:

```text
conversation_session.context_json
```

---

# ORM

## Recommended

```text
Prisma
```

---

### Why Prisma

```text
Fast Development

Strong Type Safety

Great NestJS Integration

Contest Friendly
```

---

# AI Layer

## Recommended

```text
Google Gemini API
```

Model:

```text
Configurable Gemini model (default: `gemini-3.8-flash`)
```

Responsibilities:

```text
Intent Detection

Meal Planning

Shopping List Generation
```

---

### Tool Calling Strategy

LLM KHÔNG được:

```text
Submit Order

Cancel Order

Checkout
```

---

LLM chỉ:

```text
Generate Meal Plan

Generate Shopping List

Extract Intent
```

---

# Agent Architecture

## Recommended

```text
Simple Agent Pattern
```

Không dùng:

```text
LangGraph

CrewAI

AutoGen
```

ở MVP.

---

### Why

Workflow hiện tại chỉ gồm:

```text
Meal Plan

↓

Shopping List

↓

BHX Commerce
```

Không cần graph orchestration.

---

# Context Storage

## Conversation State

```text
PostgreSQL
```

Table:

```text
conversation_session
```

---

Example:

```json
{
  "state":"SHOPPING_LIST_READY",

  "mealPlan": {...},

  "shoppingList": [...]
}
```

---

# Memory Strategy

## MVP

Không dùng:

```text
RAG

Embeddings

Vector DB

Knowledge Graph
```

---

Chỉ sử dụng:

```text
Conversation State

Latest Messages
```

---

# Caching

## MVP Recommended

```text
In-memory access-token cache
```

---

Reason:

```text
Contest Scale

Few Users

No Performance Requirement
```

---

### Access Token Handling

Không refresh token cho mỗi request. Backend:

```text
Check in-memory access-token cache

↓

Use token nếu còn hạn

Nếu hết hạn hoặc chưa có

↓

Refresh bằng cookie đọc từ Set-Cookie đã lưu server-side
```

Cache theo Telegram user ID, TTL không vượt quá expiresIn (dùng tối đa 270 giây khi expiresIn là 300 giây). MVP chạy một backend instance; chỉ thêm Redis khi cần nhiều instance.

---

# Authentication

## Storage

Table:

```text
bhx_account
```

Store:

```text
customerId

deviceId

refreshTokenCiphertext

identityKey
```

Refresh cookie được mã hóa bằng AES-256-GCM ở backend trước khi lưu DB, với IV ngẫu nhiên và khóa 32 byte lấy từ secret của môi trường deploy. Chỉ gửi cookie từ backend tới BHX, không gửi qua Telegram hoặc LLM.

---

### Never Store

```text
accessToken
```

---

### DeviceId Rule

DeviceId phải cố định.

Ví dụ:

```text
1 Telegram User

=

1 BHX DeviceId
```

Không thay đổi sau login thành công.

---

# Messaging Platform

## Option A - Zalo OA

### Pros

```text
Native Vietnamese Users

Good Brand Perception

Strong Local Adoption
```

---

### Cons

```text
Business Registration Required

OA Review Process

Template Restrictions
```

---

### Recommendation

Chỉ sử dụng nếu:

```text
Contest yêu cầu Zalo
```

---

# Option B - Telegram

## Recommended For MVP

### Pros

```text
No Business Registration

Bot Creation in Minutes

Fast Development

No Approval Process

Good API
```

---

### Setup Time

```text
15-30 minutes
```

---

### Recommendation

Nếu contest không bắt buộc Zalo:

```text
Use Telegram
```

---

# Option C - Facebook Messenger

### Pros

```text
Popular
```

---

### Cons

```text
Meta App Review

Page Setup

Webhook Complexity
```

---

### Recommendation

Không phù hợp MVP contest.

---

# Selected Messaging Platform for MVP

```text
Telegram Bot
```

Telegram là nền tảng đã chốt cho MVP. Zalo OA chỉ là phương án thay thế nếu contest bắt buộc.

---

# Deployment

## Recommended

```text
Railway
```

---

### Pros

```text
Fast

Cheap

Postgres Included

Simple Deployment
```

---

Alternative:

```text
Render

Fly.io

Northflank
```

---

# Project Structure

```text
src

├── modules

│   ├── auth
│   ├── agent
│   ├── commerce
│   ├── bhx
│   └── messaging

├── common

├── database

├── config

└── app.module.ts
```

---

# Module Responsibilities

## Auth Module

```text
OTP Login

Refresh Token

Account Management
```

---

## Agent Module

```text
Intent Detection

Meal Planning

Shopping List Generation
```

---

## Commerce Module

```text
Workflow Engine

Cart Management

Checkout Management
```

---

## BHX Module

```text
BHX API Wrapper

Authentication APIs

Commerce APIs

Order APIs
```

---

## Messaging Module

```text
Telegram Bot
```

---

# Final Contest Stack

```text
Backend
    NestJS

Database
    PostgreSQL

ORM
    Prisma

LLM
    Google Gemini API

Messaging
    Telegram Bot

Deployment
    Railway

Storage
    PostgreSQL Only
```

để hoàn thành flow:

```text
Meal Planning
↓
Shopping List
↓
BHX Cart
↓
QR Payment
```

một cách ổn định cho bài thi/contest.
