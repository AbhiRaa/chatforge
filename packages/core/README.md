# @chatforge/core

Shared types, constants, and utilities used by all other packages.

## Types

All types are defined with Zod schemas and exported as both runtime validators and TypeScript types.

| Export | Description |
|--------|-------------|
| `Tenant`, `TenantConfig`, `Platform` | Tenant and platform configuration |
| `User`, `UserRole` | User accounts and RBAC roles (owner/admin/member) |
| `ChatMessage`, `Conversation`, `MessageRole` | Chat data structures |
| `KnowledgeDocument`, `KnowledgeChunk`, `DocumentStatus`, `DocumentType` | Knowledge base |
| `Product`, `ProductImage`, `ProductVariant`, `Category`, `PaginatedResult` | Product catalog |
| `Order`, `OrderLineItem`, `OrderAddress`, `ShipmentTracking` | Orders and shipping |
| `Lead` | Captured leads from chat |
| `AnalyticsEvent`, `AnalyticsDaily` | Analytics events and daily aggregates |
| `ApiKey`, `ApiKeyType` | API key management (publishable/secret) |
| `TenantUsage` | Per-tenant usage tracking |

## Constants

| Export | Description |
|--------|-------------|
| `APP_NAME` | `"ChatForge"` |
| `DEFAULT_PAGE_SIZE`, `MAX_PAGE_SIZE` | Pagination defaults (20, 100) |
| `MAX_MESSAGE_LENGTH`, `MAX_CONVERSATION_MESSAGES` | Chat limits (4000 chars, 200 messages) |
| `SUPPORTED_LLM_PROVIDERS` | `["openai", "anthropic"]` |
| `SUPPORTED_EMBEDDING_PROVIDERS` | `["openai"]` |
| `STOP_WORDS` | Common English stop words for keyword extraction |
| `HTTP_STATUS` | HTTP status code constants |

## Utilities

| Export | Description |
|--------|-------------|
| `generateId()` | Generate a unique ID |
| `slugify(text)` | Convert text to URL-safe slug |
| `extractKeywords(messages, limit?)` | Extract top keywords from message text, filtering stop words |

## Usage

```typescript
import { type Tenant, HTTP_STATUS, generateId } from '@chatforge/core';
```
