export function getStyles(): string {
  return `
:host {
  --cf-primary: #009688;
  --cf-primary-hover: #00796b;
  --cf-primary-light: #e0f2f1;
  --cf-bg: #ffffff;
  --cf-bg-secondary: #f5f7fa;
  --cf-text: #1a2332;
  --cf-text-secondary: #6b7a8d;
  --cf-text-inverse: #ffffff;
  --cf-border: #e8ecf1;
  --cf-bubble-user: var(--cf-primary);
  --cf-bubble-bot: var(--cf-bg-secondary);
  --cf-radius: 14px;
  --cf-font: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  --cf-shadow: 0 10px 40px rgba(0, 0, 0, 0.10);
  --cf-shadow-sm: 0 2px 12px rgba(0, 0, 0, 0.06);
  --cf-transition: 200ms ease;

  font-family: var(--cf-font);
  font-size: 14px;
  line-height: 1.5;
  color: var(--cf-text);
  box-sizing: border-box;
}

:host(.cf-dark) {
  --cf-bg: #1a2332;
  --cf-bg-secondary: #243044;
  --cf-text: #e8ecf1;
  --cf-text-secondary: #8899aa;
  --cf-text-inverse: #ffffff;
  --cf-border: #2d3f56;
  --cf-shadow: 0 10px 40px rgba(0, 0, 0, 0.35);
  --cf-shadow-sm: 0 2px 12px rgba(0, 0, 0, 0.25);
  --cf-primary-light: #0d2b2a;
}

*,
*::before,
*::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

/* ===== Floating Bubble ===== */
.cf-bubble {
  position: fixed;
  bottom: 24px;
  right: 24px;
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--cf-primary), var(--cf-primary-hover));
  color: var(--cf-text-inverse);
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.18);
  transition: transform var(--cf-transition), box-shadow var(--cf-transition);
  z-index: 2147483646;
  outline: none;
}

:host(.cf-left) .cf-bubble {
  right: auto;
  left: 20px;
}

.cf-bubble:hover {
  transform: scale(1.08);
  box-shadow: 0 6px 28px rgba(0, 0, 0, 0.25);
}

.cf-bubble:focus-visible {
  box-shadow: var(--cf-shadow), 0 0 0 3px var(--cf-primary-light);
}

.cf-bubble svg {
  width: 24px;
  height: 24px;
  fill: currentColor;
  transition: transform var(--cf-transition);
}

.cf-bubble.cf-open svg {
  transform: rotate(90deg);
}

.cf-bubble-badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 20px;
  height: 20px;
  border-radius: 10px;
  background: #ef4444;
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 5px;
  pointer-events: none;
}

.cf-bubble-badge:empty,
.cf-bubble-badge[data-count="0"] {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .cf-bubble,
  .cf-bubble svg {
    transition: none;
  }
}

/* pulse animation */
.cf-bubble:not(.cf-open)::after {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  background: var(--cf-primary);
  opacity: 0;
  animation: cf-pulse 2.5s ease-in-out infinite;
  pointer-events: none;
}

@keyframes cf-pulse {
  0%, 100% { opacity: 0; transform: scale(1); }
  50% { opacity: 0.2; transform: scale(1.15); }
}

@media (prefers-reduced-motion: reduce) {
  .cf-bubble::after { animation: none; }
}

/* ===== Chat Window ===== */
.cf-window {
  position: fixed;
  bottom: 96px;
  right: 24px;
  width: 400px;
  height: 600px;
  max-height: calc(100vh - 116px);
  background: var(--cf-bg);
  border-radius: var(--cf-radius);
  box-shadow: var(--cf-shadow);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  z-index: 2147483646;
  opacity: 0;
  transform: translateY(16px) scale(0.95);
  pointer-events: none;
  transition: opacity var(--cf-transition), transform var(--cf-transition);
}

:host(.cf-left) .cf-window {
  right: auto;
  left: 20px;
}

.cf-window.cf-visible {
  opacity: 1;
  transform: translateY(0) scale(1);
  pointer-events: auto;
}

@media (prefers-reduced-motion: reduce) {
  .cf-window {
    transition: none;
  }
}

/* ===== Header ===== */
.cf-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 18px;
  background: linear-gradient(135deg, var(--cf-primary), var(--cf-primary-hover));
  color: var(--cf-text-inverse);
  flex-shrink: 0;
}

.cf-header-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  object-fit: cover;
  background: rgba(255, 255, 255, 0.2);
  flex-shrink: 0;
}

.cf-header-info {
  flex: 1;
  min-width: 0;
}

.cf-header-name {
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cf-header-status {
  font-size: 12px;
  opacity: 0.85;
  display: flex;
  align-items: center;
  gap: 4px;
}

.cf-header-status::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #34d399;
  flex-shrink: 0;
}

.cf-header-close {
  background: none;
  border: none;
  color: inherit;
  cursor: pointer;
  padding: 4px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.8;
  transition: opacity var(--cf-transition);
  flex-shrink: 0;
}

.cf-header-close:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.15);
}

.cf-header-close svg {
  width: 18px;
  height: 18px;
  fill: currentColor;
}

/* ===== Messages ===== */
.cf-messages {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  scroll-behavior: smooth;
  overscroll-behavior: contain;
}

@media (prefers-reduced-motion: reduce) {
  .cf-messages { scroll-behavior: auto; }
}

.cf-message {
  display: flex;
  flex-direction: column;
  max-width: 85%;
  animation: cf-fade-in 150ms ease;
}

@keyframes cf-fade-in {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}

@media (prefers-reduced-motion: reduce) {
  .cf-message { animation: none; }
}

.cf-message-user {
  align-self: flex-end;
}

.cf-message-assistant {
  align-self: flex-start;
}

.cf-message-bubble {
  padding: 10px 14px;
  border-radius: var(--cf-radius);
  word-wrap: break-word;
  overflow-wrap: break-word;
}

.cf-message-user .cf-message-bubble {
  background: var(--cf-bubble-user);
  color: var(--cf-text-inverse);
  border-bottom-right-radius: 4px;
}

.cf-message-assistant .cf-message-bubble {
  background: var(--cf-bubble-bot);
  color: var(--cf-text);
  border-bottom-left-radius: 4px;
}

.cf-message-time {
  font-size: 11px;
  color: var(--cf-text-secondary);
  margin-top: 4px;
  padding: 0 4px;
}

.cf-message-user .cf-message-time {
  text-align: right;
}

/* ===== Feedback thumbs ===== */
.cf-feedback-row {
  display: flex;
  gap: 4px;
  margin-top: 4px;
  padding: 0 4px;
}

.cf-feedback-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--cf-text-secondary);
  cursor: pointer;
  transition: color var(--cf-transition), background var(--cf-transition),
    border-color var(--cf-transition);
}

.cf-feedback-btn:hover {
  color: var(--cf-primary);
  background: var(--cf-primary-light);
}

.cf-feedback-btn:focus-visible {
  outline: none;
  border-color: var(--cf-primary);
}

.cf-feedback-btn.is-active {
  color: var(--cf-primary);
  background: var(--cf-primary-light);
  border-color: var(--cf-primary);
}

/* markdown inside messages */
.cf-message-bubble p {
  margin: 0;
}

.cf-message-bubble p + p {
  margin-top: 8px;
}

.cf-message-bubble strong {
  font-weight: 600;
}

.cf-message-bubble a {
  color: inherit;
  text-decoration: underline;
}

.cf-message-user .cf-message-bubble a {
  color: var(--cf-text-inverse);
}

.cf-message-assistant .cf-message-bubble a {
  color: var(--cf-primary);
}

.cf-message-bubble code {
  background: rgba(0, 0, 0, 0.06);
  padding: 1px 5px;
  border-radius: 4px;
  font-family: 'SF Mono', Monaco, Consolas, monospace;
  font-size: 0.9em;
}

.cf-message-bubble ul,
.cf-message-bubble ol {
  margin: 6px 0;
  padding-left: 20px;
}

.cf-message-bubble li {
  margin: 2px 0;
}

/* ===== Product Cards ===== */
.cf-product-grid {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding: 8px 0 4px;
  scroll-snap-type: x mandatory;
  -webkit-overflow-scrolling: touch;
}

.cf-product-grid::-webkit-scrollbar {
  height: 4px;
}

.cf-product-grid::-webkit-scrollbar-thumb {
  background: var(--cf-border);
  border-radius: 2px;
}

.cf-product-card {
  flex: 0 0 180px;
  border: 1px solid var(--cf-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--cf-bg);
  scroll-snap-align: start;
  transition: box-shadow var(--cf-transition);
}

.cf-product-card:hover {
  box-shadow: var(--cf-shadow-sm);
}

.cf-product-img {
  width: 100%;
  height: 110px;
  object-fit: cover;
  background: var(--cf-bg-secondary);
  display: block;
}

.cf-product-img-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--cf-text-secondary);
}

.cf-product-body {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cf-product-name {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--cf-text);
  line-height: 1.3;
}

.cf-product-price {
  font-size: 14px;
  font-weight: 700;
  color: var(--cf-primary);
  display: flex;
  align-items: baseline;
  gap: 4px;
  flex-wrap: wrap;
}

.cf-product-price-sale {
  color: var(--cf-primary);
  font-weight: 700;
}

.cf-product-price-regular {
  color: var(--cf-text-secondary);
  font-size: 12px;
  font-weight: 400;
  text-decoration: line-through;
}

.cf-product-stock {
  display: inline-block;
  font-size: 11px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 4px;
  width: fit-content;
}

.cf-product-stock-in {
  color: #15803d;
  background: #dcfce7;
}

.cf-product-stock-out {
  color: #991b1b;
  background: #fee2e2;
}

.cf-product-stock-backorder {
  color: #92400e;
  background: #fef3c7;
}

:host(.cf-dark) .cf-product-stock-in {
  color: #86efac;
  background: #14532d;
}

:host(.cf-dark) .cf-product-stock-out {
  color: #fca5a5;
  background: #7f1d1d;
}

:host(.cf-dark) .cf-product-stock-backorder {
  color: #fcd34d;
  background: #78350f;
}

.cf-product-actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 4px;
}

/* Single CTA per card. Was previously a small text link sitting
   beneath an 'Add to Cart' button (TODO-CARD-ADD-TO-CART). Now
   it's the primary action and styled as such — filled button,
   text-inverse color. */
.cf-product-view {
  display: block;
  padding: 6px 0;
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--cf-text-inverse);
  background: var(--cf-primary);
  border-radius: 6px;
  text-decoration: none;
  transition: opacity var(--cf-transition);
}

.cf-product-view:hover {
  opacity: 0.9;
}

@media (max-width: 767px) {
  .cf-product-grid {
    flex-direction: column;
    overflow-x: visible;
  }

  .cf-product-card {
    flex: 0 0 auto;
    width: 100%;
  }
}

/* ===== Order Tracking (card + package journey) ===== */
.cf-order-track {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 6px;
}

.cf-order-card,
.cf-track-card {
  border: 1px solid var(--cf-border);
  border-radius: 12px;
  background: var(--cf-bg);
  box-shadow: var(--cf-shadow-sm);
  padding: 12px 14px;
}

.cf-order-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cf-order-num {
  font-size: 14px;
  font-weight: 700;
  color: var(--cf-text);
}

.cf-order-status {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--cf-primary-light);
  white-space: nowrap;
}

.cf-order-date {
  font-size: 11.5px;
  color: var(--cf-text-secondary);
  margin-top: 2px;
}

.cf-order-items {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--cf-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cf-order-item {
  font-size: 12.5px;
  color: var(--cf-text);
}

.cf-order-item-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}

.cf-order-item-name {
  /* Full product name — wrap rather than truncate. */
  overflow-wrap: anywhere;
  line-height: 1.35;
}

.cf-order-item-amt {
  font-weight: 600;
  white-space: nowrap;
}

.cf-order-item-opt {
  font-size: 11.5px;
  color: var(--cf-text-secondary);
  margin-top: 2px;
  padding-left: 10px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.cf-order-item-opt-k {
  color: var(--cf-text-secondary);
}

.cf-order-totals {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--cf-border);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cf-order-total-row {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 12.5px;
  color: var(--cf-text-secondary);
}

.cf-order-total-row span:last-child {
  color: var(--cf-text);
}

.cf-order-total-row.is-total {
  margin-top: 4px;
  padding-top: 6px;
  border-top: 1px solid var(--cf-border);
  font-size: 14px;
  font-weight: 700;
}

.cf-order-total-row.is-total span {
  color: var(--cf-text);
}

.cf-order-pay {
  margin-top: 10px;
  font-size: 12px;
  color: var(--cf-text-secondary);
}

.cf-order-pay.is-paid {
  font-weight: 600;
  color: #15803d;
}

:host(.cf-dark) .cf-order-pay.is-paid {
  color: #86efac;
}

/* Shipment journey */
.cf-track-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.cf-track-icon {
  display: inline-flex;
  width: 18px;
  height: 18px;
}

.cf-track-icon svg {
  width: 18px;
  height: 18px;
  fill: var(--cf-primary);
}

.cf-track-carrier {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--cf-text);
}

.cf-track-meta {
  font-size: 11.5px;
  color: var(--cf-text-secondary);
  margin-top: 2px;
}

.cf-track-status {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--cf-text);
  margin-top: 8px;
}

.cf-track-timeline {
  margin-top: 12px;
}

.cf-track-event {
  position: relative;
  padding: 0 0 14px 20px;
}

.cf-track-event:last-child {
  padding-bottom: 0;
}

/* Vertical connector line between dots */
.cf-track-event::before {
  content: '';
  position: absolute;
  left: 4px;
  top: 4px;
  bottom: 0;
  width: 2px;
  background: var(--cf-border);
}

.cf-track-event:last-child::before {
  display: none;
}

.cf-track-dot {
  position: absolute;
  left: 0;
  top: 2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--cf-border);
}

.cf-track-event.is-current .cf-track-dot {
  /* fill colour set inline to the tenant primary */
  box-shadow: 0 0 0 3px var(--cf-primary-light);
}

.cf-track-event-msg {
  font-size: 12.5px;
  color: var(--cf-text-secondary);
  line-height: 1.3;
}

.cf-track-event.is-current .cf-track-event-msg {
  font-weight: 700;
  color: var(--cf-text);
}

.cf-track-event-sub {
  font-size: 11px;
  color: var(--cf-text-secondary);
  margin-top: 1px;
}

/* ===== Quick Actions ===== */
.cf-quick-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 4px 16px 8px;
  justify-content: center;
}

.cf-quick-action {
  padding: 4px 10px;
  border-radius: var(--cf-radius);
  border: 1px solid var(--cf-primary);
  background: var(--cf-bg);
  color: var(--cf-primary);
  font-size: 12px;
  cursor: pointer;
  transition: background var(--cf-transition), color var(--cf-transition);
  white-space: nowrap;
}

.cf-quick-action:hover {
  background: var(--cf-primary);
  color: #fff;
}

/* ===== Typing Indicator ===== */
.cf-typing {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 10px 14px;
  background: var(--cf-bubble-bot);
  border-radius: var(--cf-radius);
  border-bottom-left-radius: 4px;
  align-self: flex-start;
  max-width: 85%;
}

.cf-typing-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--cf-text-secondary);
  animation: cf-typing-bounce 1.2s ease-in-out infinite;
}

.cf-typing-dot:nth-child(2) { animation-delay: 0.15s; }
.cf-typing-dot:nth-child(3) { animation-delay: 0.3s; }

@keyframes cf-typing-bounce {
  0%, 60%, 100% { transform: translateY(0); opacity: 0.4; }
  30% { transform: translateY(-4px); opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .cf-typing-dot { animation: none; opacity: 0.6; }
}

/* ===== Input Area ===== */
.cf-input-area {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--cf-border);
  background: var(--cf-bg);
}

.cf-input {
  flex: 1;
  max-height: 120px;
  min-height: 40px;
  padding: 10px 14px;
  border: 1px solid var(--cf-border);
  border-radius: var(--cf-radius);
  background: var(--cf-bg);
  color: var(--cf-text);
  font-family: var(--cf-font);
  font-size: 14px;
  line-height: 1.4;
  resize: none;
  outline: none;
  transition: border-color var(--cf-transition);
  /* Hide the scrollbar track until content actually exceeds max-height.
     autoResize() in input-area.ts flips this to auto at runtime when
     needed. Without this, macOS always-show-scrollbars and transient
     reflow (e.g. when the handoff button renders) paint a stray track
     in the empty composer. */
  overflow-y: hidden;
}

.cf-input:focus {
  border-color: var(--cf-primary);
}

.cf-input::placeholder {
  color: var(--cf-text-secondary);
}

/* iOS Safari auto-zooms on input focus when computed font-size < 16px.
   Documented WebKit behavior with no JS-side mitigation. The desktop
   composer keeps 14px for compact rendering; mobile gets 16px to defeat
   the zoom. Do NOT use viewport meta maximum-scale=1 — it disables
   pinch-zoom for low-vision users and Apple progressively ignores it. */
@media (max-width: 767px) {
  .cf-input {
    font-size: 16px;
  }
}

.cf-send-btn {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--cf-primary), var(--cf-primary-hover));
  color: var(--cf-text-inverse);
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: background var(--cf-transition), transform var(--cf-transition), box-shadow var(--cf-transition);
}

.cf-send-btn:hover:not(:disabled) {
  background: linear-gradient(135deg, var(--cf-primary-hover), var(--cf-primary));
  transform: scale(1.05);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
}

.cf-send-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.cf-send-btn svg {
  width: 18px;
  height: 18px;
  fill: currentColor;
}

/* ===== Proactive Trigger ===== */
.cf-proactive {
  position: fixed;
  bottom: 96px;
  right: 24px;
  max-width: 280px;
  background: var(--cf-bg);
  border-radius: var(--cf-radius);
  box-shadow: var(--cf-shadow);
  padding: 12px 16px;
  padding-right: 32px;
  font-size: 14px;
  color: var(--cf-text);
  z-index: 2147483645;
  animation: cf-slide-up 300ms ease;
  cursor: pointer;
}

:host(.cf-left) .cf-proactive {
  right: auto;
  left: 20px;
}

.cf-proactive-close {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 20px;
  height: 20px;
  background: none;
  border: none;
  cursor: pointer;
  color: var(--cf-text-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 14px;
  line-height: 1;
}

.cf-proactive-close:hover {
  background: var(--cf-bg-secondary);
}

@keyframes cf-slide-up {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}

@media (prefers-reduced-motion: reduce) {
  .cf-proactive { animation: none; }
}

/* ===== Welcome Message ===== */
.cf-welcome {
  text-align: center;
  padding: 24px 16px;
  color: var(--cf-text-secondary);
  font-size: 14px;
}

.cf-welcome-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--cf-text);
  margin-bottom: 8px;
}

/* ===== Handoff (WhatsApp) button ===== */
.cf-handoff-row {
  display: flex;
  justify-content: flex-start;
  align-self: flex-start;
  margin-top: 4px;
}
.cf-handoff-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  font-size: 12.5px;
  font-weight: 500;
  color: #1b7f4a;
  background: #e7f5ec;
  border: 1px solid #1b7f4a;
  border-radius: 999px;
  text-decoration: none;
  cursor: pointer;
  transition: background var(--cf-transition);
}
/* Icon-only variant — rendered when the tenant leaves handoff.buttonText
   blank. Square pill so the glyph reads as a tappable affordance. */
.cf-handoff-button.is-icon-only {
  padding: 0;
  width: 30px;
  height: 30px;
  justify-content: center;
  gap: 0;
}
.cf-handoff-button:hover {
  background: #d4ecdd;
}
:host(.cf-dark) .cf-handoff-button {
  color: #6bd598;
  background: rgba(27, 127, 74, 0.18);
  border-color: #6bd598;
}
:host(.cf-dark) .cf-handoff-button:hover {
  background: rgba(27, 127, 74, 0.3);
}
.cf-handoff-button svg {
  flex-shrink: 0;
}

/* ===== Contact-form bubble (TODO-220) =====
   Rendered inline inside an assistant bubble when a handoff site needs
   structured lead info. Visual aligned with the existing message-bubble
   + handoff-button palette so the form doesn't look grafted on. */
.cf-contact-form-bubble {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cf-contact-form-prompt {
  font-size: 13px;
  line-height: 1.45;
  color: var(--cf-text-primary);
}
.cf-contact-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cf-contact-form-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.cf-contact-form-label {
  font-size: 11px;
  font-weight: 500;
  color: var(--cf-text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.cf-contact-form-input {
  padding: 7px 10px;
  font-size: 13px;
  font-family: inherit;
  color: var(--cf-text-primary);
  background: var(--cf-bg);
  border: 1px solid var(--cf-border);
  border-radius: 8px;
  outline: none;
  transition: border-color var(--cf-transition);
}
.cf-contact-form-input:focus {
  border-color: var(--cf-primary);
}
.cf-contact-form-error {
  font-size: 11.5px;
  color: #b23a3a;
  margin-top: 2px;
}
.cf-contact-form-global-error {
  font-size: 12px;
  color: #b23a3a;
  margin-top: 6px;
}
.cf-contact-form-actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 4px;
}
.cf-contact-form-submit {
  align-self: flex-start;
  padding: 6px 14px;
  font-size: 12.5px;
  font-weight: 500;
  font-family: inherit;
  color: #fff;
  background: var(--cf-primary);
  border: none;
  border-radius: 999px;
  cursor: pointer;
  transition: background var(--cf-transition);
}
.cf-contact-form-submit:hover:not(:disabled) {
  background: var(--cf-primary-hover);
}
.cf-contact-form-submit:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.cf-contact-form-submitted {
  font-size: 12.5px;
  color: #1b7f4a;
  background: #e7f5ec;
  border: 1px solid #1b7f4a;
  border-radius: 8px;
  padding: 8px 12px;
}
:host(.cf-dark) .cf-contact-form-submitted {
  color: #6bd598;
  background: rgba(27, 127, 74, 0.18);
  border-color: #6bd598;
}
:host(.cf-dark) .cf-contact-form-error,
:host(.cf-dark) .cf-contact-form-global-error {
  color: #ff8a8a;
}

/* ===== Human-reply byline (TODO-220 Commit 8) =====
   Agent messages get a small "agent name" byline above the bubble so
   visitors can tell a human took over. Visual cue is a neutral person
   icon — no brand leak, no tenant-specific styling beyond the theme
   color inherited via currentColor. */
.cf-human-byline {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 3px;
  font-size: 11px;
  font-weight: 500;
  color: var(--cf-primary);
}
.cf-human-byline .cf-human-name {
  letter-spacing: 0.01em;
}
.cf-message-human-reply .cf-message-bubble {
  /* Slightly different tint so the agent bubble reads as a distinct
     sender even when the CSS token happens to match the bot bubble. */
  border-left: 2px solid var(--cf-primary);
}
:host(.cf-dark) .cf-human-byline {
  color: var(--cf-primary-light);
}

/* ===== Powered by footer (opt-in only) ===== */
.cf-powered-by {
  padding: 6px 12px;
  text-align: center;
  font-size: 10.5px;
  color: var(--cf-text-secondary);
  background: var(--cf-bg);
  border-top: 1px solid var(--cf-border);
  flex-shrink: 0;
}

.cf-powered-by .cf-brand {
  font-weight: 500;
}

/* Flame glyph — mirrors the dashboard's FlameMark. em-scaled so it
   tracks the surrounding font size exactly (same visual weight as the
   text). */
.cf-flame {
  display: inline-block;
  width: 1em;
  height: 1em;
  border-radius: 0.2em;
  background: linear-gradient(180deg, #2f2d29, #121210);
  position: relative;
  vertical-align: -0.15em;
  margin-right: 0.4em;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.05);
}
.cf-flame::before {
  content: "";
  position: absolute;
  width: 0.36em;
  height: 0.36em;
  border-radius: 0.08em;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%) rotate(45deg);
  background: linear-gradient(135deg, #ffb066, #e56a1a 55%, #973d0f);
  box-shadow: 0 0 0.6em rgba(229, 106, 26, 0.7);
}

/* ===== Error Banner ===== */
.cf-error {
  padding: 8px 16px;
  background: #fef2f2;
  border-bottom: 1px solid #fecaca;
  color: #991b1b;
  font-size: 12px;
  text-align: center;
}

:host(.cf-dark) .cf-error {
  background: #451a1a;
  border-color: #7f1d1d;
  color: #fca5a5;
}

/* ===== Mobile ===== */
/* iOS Safari widget anchoring (TODO-IOS-BODY-SCROLL-LOCK et al.):
 *
 * position:fixed anchors to the layout viewport. iOS shifts the
 * visual viewport on input focus (offsetTop > 0) without scrolling
 * the document, so a layout-viewport-anchored fixed element appears
 * to slide off-screen during keyboard transitions. Anchoring top:
 * to var(--cf-vv-offset-top) keeps the widget glued to the visible
 * slice. widget.ts listens to visualViewport resize AND scroll
 * events and writes both --cf-vv-offset-top and --cf-vv-height
 * to the shadow host (custom properties inherit through shadow DOM).
 *
 * Fallback chain via var():
 * - --cf-vv-offset-top → 0 when JS hasn't run / visualViewport
 *   unsupported. Same as the prior layout-viewport anchoring.
 * - --cf-vv-height → 100dvh when unset. dvh tracks Android/desktop
 *   keyboards correctly; only iOS needs the explicit JS path.
 *
 * inset:auto resets the prior inset:0 longhands so our explicit
 * top/left and bottom:auto / right:auto aren't fighting an
 * over-constraint.
 *
 * touch-action:none on .cf-window blocks panning/zooming gestures
 * from leaking through to the host page. Children that legitimately
 * need vertical pan (.cf-messages list scroll, .cf-input textarea
 * overflow scroll) re-enable touch-action:pan-y below — together
 * with overscroll-behavior:contain on .cf-messages this contains
 * scroll fully inside the widget. */
@media (max-width: 767px) {
  .cf-window {
    position: fixed;
    inset: auto;
    top: var(--cf-vv-offset-top, 0);
    left: 0;
    right: auto;
    bottom: auto;
    width: 100%;
    height: var(--cf-vv-height, 100dvh);
    max-height: var(--cf-vv-height, 100dvh);
    border-radius: 0;
    touch-action: none;
  }

  :host(.cf-left) .cf-window {
    left: 0;
  }

  .cf-window.cf-visible {
    transform: none;
  }

  .cf-header-close svg {
    width: 22px;
    height: 22px;
  }

  /* Re-enable vertical pan on the scrollable children of .cf-window. */
  .cf-messages { touch-action: pan-y; }
  .cf-input    { touch-action: pan-y; }
}

/* ===== RTL ===== */
:host([dir="rtl"]) .cf-message-user { align-self: flex-start; }
:host([dir="rtl"]) .cf-message-assistant { align-self: flex-end; }
:host([dir="rtl"]) .cf-message-user .cf-message-bubble { border-bottom-right-radius: var(--cf-radius); border-bottom-left-radius: 4px; }
:host([dir="rtl"]) .cf-message-assistant .cf-message-bubble { border-bottom-left-radius: var(--cf-radius); border-bottom-right-radius: 4px; }
:host([dir="rtl"]) .cf-bubble { right: auto; left: 20px; }
:host([dir="rtl"]) .cf-window { right: auto; left: 20px; }
:host([dir="rtl"]) .cf-proactive { right: auto; left: 20px; }
:host([dir="rtl"]) .cf-messages { direction: rtl; }
:host([dir="rtl"]) .cf-header { direction: rtl; }

/* ===== Scrollbar ===== */
.cf-messages::-webkit-scrollbar {
  width: 5px;
}

.cf-messages::-webkit-scrollbar-track {
  background: transparent;
}

.cf-messages::-webkit-scrollbar-thumb {
  background: var(--cf-border);
  border-radius: 3px;
}

.cf-messages::-webkit-scrollbar-thumb:hover {
  background: var(--cf-text-secondary);
}
`;
}
