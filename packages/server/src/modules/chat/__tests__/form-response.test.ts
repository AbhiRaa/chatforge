import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockMessageFindUnique = vi.fn();
const mockMessageCreate = vi.fn();
const mockMessageUpdate = vi.fn();
const mockLeadCapture = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    chatMessage: {
      findUnique: mockMessageFindUnique,
      create: mockMessageCreate,
      update: mockMessageUpdate,
    },
    conversation: { findUnique: vi.fn() },
    lead: { findFirst: vi.fn() },
  }),
}));

vi.mock('../../lead/lead.service.js', () => ({
  LeadService: class {
    capture = mockLeadCapture;
  },
}));

vi.mock('../chat.service.js', () => ({
  ChatService: vi.fn().mockImplementation(() => ({})),
  // Re-export `isValidNameOrOrg` so `lead-intel.validators` (which imports
  // it from this module) keeps working after the mock replaces the class.
  isValidNameOrOrg: (s: string): boolean =>
    typeof s === 'string' && s.trim().length > 0 && s.length < 200,
}));

vi.mock('../productSearch.service.js', () => ({
  ProductSearchService: vi.fn().mockImplementation(() => ({})),
}));

vi.mock('../feedback.service.js', () => ({
  FeedbackService: vi.fn().mockImplementation(() => ({})),
}));

vi.mock('../../analytics/analytics.service.js', () => ({
  AnalyticsService: vi.fn().mockImplementation(() => ({ track: vi.fn() })),
}));

vi.mock('@chatforge/core', async () => {
  const actual = await vi.importActual<typeof import('@chatforge/core')>(
    '@chatforge/core',
  );
  return {
    ...actual,
    generateId: () => 'receipt-uuid',
  };
});

import { ChatController } from '../chat.controller.js';

function makeController() {
  const service = { sendMessageStream: vi.fn() } as unknown as {
    sendMessageStream: ReturnType<typeof vi.fn>;
  };
  return new ChatController(
    service as unknown as ConstructorParameters<typeof ChatController>[0],
  );
}

function makeReq(params: Record<string, string>, body: unknown): Partial<Request> {
  return { params, body } as Partial<Request>;
}

function makeRes(tenantId = 'tenant-1') {
  const status = vi.fn().mockReturnThis();
  const json = vi.fn().mockReturnThis();
  return {
    status,
    json,
    locals: {
      tenantId,
      tenant: { id: tenantId, name: 'Acme', platform: 'CUSTOM', siteUrl: null, config: {} },
    },
  } as unknown as Response;
}

describe('POST /api/chat/messages/:messageId/form-response', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLeadCapture.mockResolvedValue({ id: 'lead-1' });
    mockMessageCreate.mockResolvedValue({ id: 'receipt-uuid' });
    mockMessageUpdate.mockResolvedValue({});
  });

  it('returns 404 when the prompt message does not exist', async () => {
    mockMessageFindUnique.mockResolvedValue(null);
    const controller = makeController();
    const req = makeReq(
      { messageId: '00000000-0000-0000-0000-000000000001' },
      {
        visitorId: 'v-1',
        values: { firstName: 'Ada', email: 'ada@acme.local', phone: '+919876543210' },
      },
    );
    const res = makeRes();

    await expect(
      controller.submitFormResponse(req as Request, res as Response),
    ).rejects.toThrow(/not found/i);
  });

  it('returns 404 when the prompt belongs to a different tenant (cross-tenant leak guard)', async () => {
    mockMessageFindUnique.mockResolvedValue({
      id: 'msg-1',
      metadata: { type: 'contact-form', state: 'pending' },
      conversation: { id: 'conv-1', tenantId: 'tenant-OTHER' },
    });
    const controller = makeController();
    const req = makeReq(
      { messageId: '00000000-0000-0000-0000-000000000001' },
      {
        visitorId: 'v-1',
        values: { firstName: 'Ada', email: 'ada@acme.local', phone: '+919876543210' },
      },
    );
    const res = makeRes('tenant-1');

    await expect(
      controller.submitFormResponse(req as Request, res as Response),
    ).rejects.toThrow(/not found/i);
  });

  it('returns 200 alreadySubmitted:true on replay without re-capturing the lead', async () => {
    mockMessageFindUnique.mockResolvedValue({
      id: 'msg-1',
      metadata: { type: 'contact-form', state: 'submitted' },
      conversation: { id: 'conv-1', tenantId: 'tenant-1' },
    });
    const controller = makeController();
    const req = makeReq(
      { messageId: '00000000-0000-0000-0000-000000000001' },
      {
        visitorId: 'v-1',
        values: { firstName: 'Ada', email: 'ada@acme.local', phone: '+919876543210' },
      },
    );
    const res = makeRes();

    await controller.submitFormResponse(req as Request, res as Response);
    expect(res.json).toHaveBeenCalledWith({ ok: true, alreadySubmitted: true });
    expect(mockLeadCapture).not.toHaveBeenCalled();
    expect(mockMessageCreate).not.toHaveBeenCalled();
  });

  it('returns 400 with fieldErrors when email is malformed', async () => {
    mockMessageFindUnique.mockResolvedValue({
      id: 'msg-1',
      metadata: { type: 'contact-form', state: 'pending' },
      conversation: { id: 'conv-1', tenantId: 'tenant-1' },
    });
    const controller = makeController();
    const req = makeReq(
      { messageId: '00000000-0000-0000-0000-000000000001' },
      {
        visitorId: 'v-1',
        values: { firstName: 'Ada', email: 'not-an-email', phone: '+919876543210' },
      },
    );
    const res = makeRes();

    await controller.submitFormResponse(req as Request, res as Response);
    expect(res.status).toHaveBeenCalledWith(400);
    const jsonCall = (res.json as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0]! as {
      fieldErrors: Record<string, string>;
    };
    expect(jsonCall.fieldErrors).toHaveProperty('email');
    expect(mockLeadCapture).not.toHaveBeenCalled();
  });

  it('returns 400 with fieldErrors when phone is not a valid Indian mobile (+91 default)', async () => {
    mockMessageFindUnique.mockResolvedValue({
      id: 'msg-1',
      metadata: { type: 'contact-form', state: 'pending' },
      conversation: { id: 'conv-1', tenantId: 'tenant-1' },
    });
    const controller = makeController();
    const req = makeReq(
      { messageId: '00000000-0000-0000-0000-000000000001' },
      {
        visitorId: 'v-1',
        values: { firstName: 'Ada', email: 'ada@acme.local', phone: '123' },
      },
    );
    const res = makeRes();

    await controller.submitFormResponse(req as Request, res as Response);
    expect(res.status).toHaveBeenCalledWith(400);
    const jsonCall = (res.json as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0]! as {
      fieldErrors: Record<string, string>;
    };
    expect(jsonCall.fieldErrors).toHaveProperty('phone');
  });

  it('persists receipt + flips prompt state + captures lead on valid submission', async () => {
    mockMessageFindUnique.mockResolvedValue({
      id: 'msg-1',
      metadata: {
        type: 'contact-form',
        state: 'pending',
        fields: ['firstName', 'email', 'phone'],
        required: ['firstName', 'email', 'phone'],
      },
      conversation: { id: 'conv-1', tenantId: 'tenant-1' },
    });

    const controller = makeController();
    const req = makeReq(
      { messageId: '00000000-0000-0000-0000-000000000001' },
      {
        visitorId: 'v-1',
        values: {
          firstName: 'Ada',
          lastName: 'Lovelace',
          email: 'Ada@ACME.local',
          phone: '+91 9876543210',
        },
      },
    );
    const res = makeRes();

    await controller.submitFormResponse(req as Request, res as Response);

    // Receipt row written with the response metadata and normalized values.
    const createCall = mockMessageCreate.mock.calls[0]![0]! as {
      data: {
        conversationId: string;
        role: string;
        metadata: {
          type: string;
          parentMessageId: string;
          values: Record<string, string>;
        };
      };
    };
    expect(createCall.data.conversationId).toBe('conv-1');
    expect(createCall.data.role).toBe('user');
    expect(createCall.data.metadata.type).toBe('contact-form-response');
    expect(createCall.data.metadata.parentMessageId).toBe(
      '00000000-0000-0000-0000-000000000001',
    );
    expect(createCall.data.metadata.values.email).toBe('ada@acme.local'); // lowercased
    expect(createCall.data.metadata.values.phone).toBe('+919876543210'); // E.164

    // Prompt flipped to submitted so replay renders the filled-state card.
    const updateCall = mockMessageUpdate.mock.calls[0]![0]! as {
      data: { metadata: { state: string } };
    };
    expect(updateCall.data.metadata.state).toBe('submitted');

    // LeadService.capture invoked with the same normalized values.
    const captureCall = mockLeadCapture.mock.calls[0]![0]! as {
      email: string;
      phone: string;
      name: string;
      source: string;
    };
    expect(captureCall.email).toBe('ada@acme.local');
    expect(captureCall.phone).toBe('+919876543210');
    expect(captureCall.name).toBe('Ada Lovelace');
    expect(captureCall.source).toBe('contact-form');

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, messageId: 'receipt-uuid' });
  });
});
