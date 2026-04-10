import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import { ZodError, z } from 'zod';

import { errorHandler } from '../error-handler.js';
import { AppError } from '../../lib/errors.js';

function createMockReq(): Request {
  return {
    url: '/test',
    method: 'GET',
    log: {
      error: vi.fn(),
    },
  } as unknown as Request;
}

function createMockRes(): Response {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
  return res;
}

describe('errorHandler', () => {
  const next: NextFunction = vi.fn();
  let req: Request;
  let res: Response;

  beforeEach(() => {
    vi.clearAllMocks();
    req = createMockReq();
    res = createMockRes();
  });

  it('should handle ZodError with 400 status and validation details', () => {
    const schema = z.object({ email: z.string().email() });
    let zodError: ZodError;
    try {
      schema.parse({ email: 'invalid' });
      throw new Error('Should not reach here');
    } catch (e) {
      zodError = e as ZodError;
    }

    errorHandler(zodError!, req, res, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Validation error',
      details: expect.any(Object),
    });
  });

  it('should handle AppError with its statusCode', () => {
    const appError = new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');

    errorHandler(appError, req, res, next);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Tenant not found' });
  });

  it('should handle AppError with 409 conflict', () => {
    const appError = new AppError('Slug already exists', 409, 'CONFLICT');

    errorHandler(appError, req, res, next);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: 'Slug already exists' });
  });

  it('should handle generic Error with 500 status (non-production)', () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';

    const genericError = new Error('Something broke');

    errorHandler(genericError, req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Something broke' });
    expect(req.log?.error).toHaveBeenCalled();

    process.env.NODE_ENV = originalEnv;
  });

  it('should hide error message in production for 500 errors', () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    const genericError = new Error('Secret internal detail');

    errorHandler(genericError, req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Internal server error' });

    process.env.NODE_ENV = originalEnv;
  });

  it('should log 500 errors with req.log.error', () => {
    const genericError = new Error('DB connection failed');

    errorHandler(genericError, req, res, next);

    expect(req.log?.error).toHaveBeenCalledWith(
      { err: genericError, url: '/test', method: 'GET' },
      'Unhandled server error',
    );
  });

  it('should not log 4xx errors', () => {
    const clientError = new AppError('Bad request', 400, 'BAD_REQUEST');

    errorHandler(clientError, req, res, next);

    expect(req.log?.error).not.toHaveBeenCalled();
  });

  it('should handle non-Error objects with 500 status', () => {
    const weirdError = { message: 'not a real Error instance' };

    errorHandler(weirdError as Error, req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});
