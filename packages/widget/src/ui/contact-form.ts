import type {
  ContactFormField,
  ContactFormPayload,
  ContactFormValues,
  ContactFormSubmitError,
  ContactFormSubmitResult,
} from '../types';

export type ContactFormSubmitFn = (
  messageId: string,
  values: ContactFormValues,
) => Promise<ContactFormSubmitResult | ContactFormSubmitError>;

const FIELD_LABELS: Record<ContactFormField, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  phone: 'Phone',
};

const FIELD_INPUT_TYPE: Record<ContactFormField, string> = {
  firstName: 'text',
  lastName: 'text',
  email: 'email',
  phone: 'tel',
};

const FIELD_AUTOCOMPLETE: Record<ContactFormField, AutoFill> = {
  firstName: 'given-name',
  lastName: 'family-name',
  email: 'email',
  phone: 'tel',
};

/**
 * Renders an inline contact-form card inside a chat bubble. The form honors
 * the server's declared `fields` + `required` + `prefilled` metadata so the
 * widget stays in sync when the server changes the shape without a widget
 * redeploy. Client-side validation is UX-only — the server is authoritative
 * and re-validates via lead-intel.validators.
 *
 * States:
 *   pending    — inputs + Submit button
 *   submitting — Submit disabled, spinner label
 *   submitted  — collapsed "Thanks, our team will reply soon" confirmation
 *   error      — inputs with per-field error message rows
 *
 * `onSubmit` is a network call; non-ok results with fieldErrors populate the
 * inline errors; network-level throws surface a single generic error row.
 */
export function createContactForm(
  payload: ContactFormPayload,
  onSubmit: ContactFormSubmitFn,
): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'cf-message cf-message-assistant cf-contact-form-wrapper';
  wrapper.dataset.messageId = payload.messageId;

  const bubble = document.createElement('div');
  bubble.className = 'cf-message-bubble cf-contact-form-bubble';

  const prompt = document.createElement('div');
  prompt.className = 'cf-contact-form-prompt';
  prompt.textContent = payload.content;
  bubble.appendChild(prompt);

  if (payload.metadata.state === 'submitted') {
    bubble.appendChild(renderSubmittedState());
    wrapper.appendChild(bubble);
    return wrapper;
  }

  const form = document.createElement('form');
  form.className = 'cf-contact-form';
  form.setAttribute('novalidate', 'true');

  const fields = payload.metadata.fields;
  const required = new Set(payload.metadata.required);
  const prefilled = payload.metadata.prefilled ?? {};

  const inputs = new Map<ContactFormField, HTMLInputElement>();
  const errorEls = new Map<ContactFormField, HTMLElement>();

  for (const field of fields) {
    const row = document.createElement('label');
    row.className = 'cf-contact-form-row';

    const labelText = document.createElement('span');
    labelText.className = 'cf-contact-form-label';
    labelText.textContent =
      FIELD_LABELS[field] + (required.has(field) ? ' *' : '');

    const input = document.createElement('input');
    input.className = 'cf-contact-form-input';
    input.type = FIELD_INPUT_TYPE[field];
    input.name = field;
    input.autocomplete = FIELD_AUTOCOMPLETE[field];
    input.value = prefilled[field] ?? '';
    if (required.has(field)) input.required = true;
    input.setAttribute('aria-label', FIELD_LABELS[field]);

    const error = document.createElement('div');
    error.className = 'cf-contact-form-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;

    row.appendChild(labelText);
    row.appendChild(input);
    row.appendChild(error);
    form.appendChild(row);

    inputs.set(field, input);
    errorEls.set(field, error);
  }

  const actions = document.createElement('div');
  actions.className = 'cf-contact-form-actions';

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'cf-contact-form-submit';
  submitBtn.textContent = 'Submit';
  actions.appendChild(submitBtn);

  const globalError = document.createElement('div');
  globalError.className = 'cf-contact-form-global-error';
  globalError.setAttribute('role', 'alert');
  globalError.hidden = true;
  actions.appendChild(globalError);

  form.appendChild(actions);
  bubble.appendChild(form);
  wrapper.appendChild(bubble);

  // Focus the first empty required input. Falls back to the first required
  // field if everything is pre-filled.
  queueMicrotask(() => {
    for (const field of fields) {
      if (!required.has(field)) continue;
      const el = inputs.get(field);
      if (el && !el.value.trim()) {
        el.focus();
        return;
      }
    }
    const firstRequired = fields.find((f) => required.has(f));
    if (firstRequired) inputs.get(firstRequired)?.focus();
  });

  function clearErrors(): void {
    for (const el of errorEls.values()) {
      el.hidden = true;
      el.textContent = '';
    }
    globalError.hidden = true;
    globalError.textContent = '';
  }

  function showFieldError(field: ContactFormField, message: string): void {
    const el = errorEls.get(field);
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
  }

  function validateClient(): ContactFormValues | null {
    clearErrors();
    let ok = true;

    const values: Record<ContactFormField, string> = {
      firstName: (inputs.get('firstName')?.value ?? '').trim(),
      lastName: (inputs.get('lastName')?.value ?? '').trim(),
      email: (inputs.get('email')?.value ?? '').trim(),
      phone: (inputs.get('phone')?.value ?? '').trim(),
    };

    for (const field of required) {
      if (!values[field]) {
        showFieldError(field, 'This field is required');
        ok = false;
      }
    }

    // Lightweight shape checks — server is authoritative. These exist only
    // to spare the round-trip for trivially-bad input.
    if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
      showFieldError('email', 'Enter a valid email address');
      ok = false;
    }
    if (values.phone && values.phone.replace(/\D/g, '').length < 7) {
      showFieldError('phone', 'Enter a valid phone number');
      ok = false;
    }

    if (!ok) return null;

    const result: ContactFormValues = {
      firstName: values.firstName,
      email: values.email,
      phone: values.phone,
    };
    if (values.lastName) result.lastName = values.lastName;
    return result;
  }

  async function handleSubmit(event: Event): Promise<void> {
    event.preventDefault();
    const values = validateClient();
    if (!values) return;

    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending…';

    let response: ContactFormSubmitResult | ContactFormSubmitError;
    try {
      response = await onSubmit(payload.messageId, values);
    } catch {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit';
      globalError.textContent = 'Could not submit — please try again.';
      globalError.hidden = false;
      return;
    }

    if (response.ok) {
      form.remove();
      bubble.appendChild(renderSubmittedState());
      return;
    }

    submitBtn.disabled = false;
    submitBtn.textContent = 'Submit';

    if (response.fieldErrors) {
      for (const [field, message] of Object.entries(response.fieldErrors)) {
        if (message) showFieldError(field as ContactFormField, message);
      }
    }
    if (response.message && !response.fieldErrors) {
      globalError.textContent = response.message;
      globalError.hidden = false;
    }
  }

  form.addEventListener('submit', (e) => {
    void handleSubmit(e);
  });

  return wrapper;
}

function renderSubmittedState(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'cf-contact-form-submitted';
  el.textContent = 'Thanks — our team will reply shortly.';
  return el;
}
