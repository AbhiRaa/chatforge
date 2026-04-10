# @chatforge/dashboard

React admin panel for ChatForge tenants.

## Tech Stack

- React 19 with TanStack Query for server state
- Tailwind CSS v4 for styling
- Recharts for analytics visualizations
- React Router v7 for navigation
- Axios with JWT interceptor and automatic token refresh

## Pages

| Page | Route | Description |
|------|-------|-------------|
| Login | `/login` | Email/password/tenant authentication |
| Dashboard | `/` | Metrics cards with trend indicators |
| Conversations | `/conversations` | Paginated conversation list |
| Conversation Detail | `/conversations/:id` | Full message transcript |
| Knowledge Base | `/knowledge` | CRUD for documents, sync status badges |
| Widget Config | `/widget-config` | Live preview, color picker, quick actions editor |
| Analytics | `/analytics` | Line charts, bar charts, keyword cloud |
| Settings | `/settings` | Tenant info, API key management |
| Integrations | `/integrations` | WooCommerce connect, WhatsApp/Email placeholders |

## Development

```bash
pnpm dev          # Vite dev server (http://localhost:5173)
pnpm build        # production build
pnpm preview      # preview production build
pnpm typecheck    # type-check without emit
pnpm test         # run tests
```

## Authentication

The dashboard uses JWT with refresh token rotation. The Axios client automatically intercepts 401 responses and refreshes the access token. Users log in with email, password, and tenant slug.

## Layout

Sidebar navigation with a responsive mobile hamburger menu. All pages are wrapped in a shared layout component.
