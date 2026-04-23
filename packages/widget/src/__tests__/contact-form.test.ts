/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createContactForm } from '../ui/contact-form';
import type { ContactFormPayload } from '../types';

const basePayload: ContactFormPayload = {
  messageId: 'prompt-1',
  content: 'Introduce yourself to deliver your message.',
  metadata: {
    type: 'contact-form',
    state: 'pending',
    fields: ['firstName', 'lastName', 'email', 'phone'],
    required: ['firstName', 'email', 'phone'],
  },
};

describe('createContactForm', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders an input for every declared field with correct required markers', () => {
    const form = createContactForm(basePayload, async () => ({ ok: true }));
    document.body.appendChild(form);

    const inputs = form.querySelectorAll('input');
    expect(inputs.length).toBe(4);

    const byName = new Map<string, HTMLInputElement>();
    inputs.forEach((el) => byName.set((el as HTMLInputElement).name, el as HTMLInputElement));

    expect(byName.get('firstName')!.required).toBe(true);
    expect(byName.get('email')!.required).toBe(true);
    expect(byName.get('phone')!.required).toBe(true);
    expect(byName.get('lastName')!.required).toBe(false);
  });

  it('pre-fills input values from metadata.prefilled', () => {
    const payload: ContactFormPayload = {
      ...basePayload,
      metadata: {
        ...basePayload.metadata,
        prefilled: { email: 'ada@acme.local' },
      },
    };
    const form = createContactForm(payload, async () => ({ ok: true }));
    document.body.appendChild(form);

    const email = form.querySelector<HTMLInputElement>('input[name="email"]');
    expect(email?.value).toBe('ada@acme.local');
  });

  it('renders the submitted-state confirmation card without inputs when state is submitted', () => {
    const payload: ContactFormPayload = {
      ...basePayload,
      metadata: { ...basePayload.metadata, state: 'submitted' },
    };
    const el = createContactForm(payload, async () => ({ ok: true }));
    document.body.appendChild(el);

    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('.cf-contact-form-submitted')).not.toBeNull();
  });

  it('blocks submit with inline error when a required field is empty', async () => {
    const onSubmit = vi.fn();
    const form = createContactForm(basePayload, onSubmit);
    document.body.appendChild(form);

    const formEl = form.querySelector('form')!;
    const event = new Event('submit', { cancelable: true });
    formEl.dispatchEvent(event);

    // No network call — client-side validation rejected the submit.
    expect(onSubmit).not.toHaveBeenCalled();

    // At least one inline error row is visible.
    const errors = Array.from(form.querySelectorAll<HTMLElement>('.cf-contact-form-error'))
      .filter((el) => !el.hidden);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('sends normalized values to onSubmit and collapses to submitted state on success', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ ok: true });
    const form = createContactForm(basePayload, onSubmit);
    document.body.appendChild(form);

    form.querySelector<HTMLInputElement>('input[name="firstName"]')!.value = 'Ada';
    form.querySelector<HTMLInputElement>('input[name="email"]')!.value = 'ada@acme.local';
    form.querySelector<HTMLInputElement>('input[name="phone"]')!.value = '+919876543210';

    const formEl = form.querySelector('form')!;
    formEl.dispatchEvent(new Event('submit', { cancelable: true }));

    // Flush the microtask queue so the async submit handler resolves.
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [messageId, values] = onSubmit.mock.calls[0]!;
    expect(messageId).toBe('prompt-1');
    expect(values).toMatchObject({
      firstName: 'Ada',
      email: 'ada@acme.local',
      phone: '+919876543210',
    });

    // Collapsed state visible, form inputs gone.
    expect(form.querySelector('form')).toBeNull();
    expect(form.querySelector('.cf-contact-form-submitted')).not.toBeNull();
  });

  it('renders per-field server errors when onSubmit returns ok:false with fieldErrors', async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      ok: false,
      fieldErrors: { email: 'Server says invalid' },
    });
    const form = createContactForm(basePayload, onSubmit);
    document.body.appendChild(form);

    form.querySelector<HTMLInputElement>('input[name="firstName"]')!.value = 'Ada';
    form.querySelector<HTMLInputElement>('input[name="email"]')!.value = 'ada@acme.local';
    form.querySelector<HTMLInputElement>('input[name="phone"]')!.value = '+919876543210';

    const formEl = form.querySelector('form')!;
    formEl.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));

    // Form stays visible; error row under email field is populated.
    expect(form.querySelector('form')).not.toBeNull();
    const emailRow = form.querySelector<HTMLInputElement>('input[name="email"]')!
      .parentElement!;
    const emailError = emailRow.querySelector<HTMLElement>('.cf-contact-form-error');
    expect(emailError?.hidden).toBe(false);
    expect(emailError?.textContent).toContain('Server says invalid');
  });

  it('contains no chatforge-branded strings in its DOM output (Rule 2)', () => {
    const form = createContactForm(basePayload, async () => ({ ok: true }));
    document.body.appendChild(form);
    expect(form.outerHTML.toLowerCase()).not.toContain('chatforge');
  });
});
