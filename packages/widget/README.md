# @chatforge/widget

Embeddable chat widget for ChatForge tenants. Vanilla TypeScript bundled as a single IIFE file via Vite.

## Embedding

Add the script tag to any HTML page:

```html
<script src="https://your-api-domain/widget.js" data-tenant="pk_your_publishable_key"></script>
```

The widget auto-initializes, fetches tenant config (colors, welcome message, bot name), and renders a floating chat bubble.

## Features

- Shadow DOM for complete style isolation from the host page
- SSE streaming responses from the server
- Product cards with images, prices, and links
- Quick action chips (configurable per tenant)
- Proactive trigger popup after configurable delay
- Markdown rendering (bold, italic, links, lists, code) with XSS protection
- localStorage persistence for session and visitor IDs
- Typing indicator during LLM response generation

## Customization

All theming is controlled through the tenant's widget config in the dashboard:

- **Colors**: primary color, text colors, background
- **Bot identity**: botName, companyName, avatar URL
- **Welcome message**: first message shown to new visitors
- **Quick actions**: preset buttons (e.g., "Track my order", "Return policy")
- **Dark mode**: explicit on/off or auto via `prefers-color-scheme`

No ChatForge branding is visible to end users (white-label).

## Responsive Behavior

- Desktop: floating chat window anchored to bottom-right corner
- Mobile: full-screen overlay
- Respects `prefers-reduced-motion` for animations
- RTL layout support

## Development

```bash
pnpm dev          # watch mode (rebuilds on change)
pnpm build        # production IIFE bundle
pnpm test         # run Vitest tests
pnpm typecheck    # type-check without emit
```

The production bundle is a single `dist/widget.js` file.
