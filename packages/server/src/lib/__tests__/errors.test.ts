import { describe, it, expect } from 'vitest';
import { AppError } from '../errors.js';

describe('AppError', () => {
  it('creates an error with all properties', () => {
    const err = new AppError('Not found', 404, 'NOT_FOUND');
    expect(err.message).toBe('Not found');
    expect(err.statusCode).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.isOperational).toBe(true);
    expect(err.name).toBe('AppError');
  });

  it('defaults isOperational to true', () => {
    const err = new AppError('Bad request', 400, 'BAD_REQUEST');
    expect(err.isOperational).toBe(true);
  });

  it('allows isOperational to be set to false for programmer errors', () => {
    const err = new AppError('Unexpected failure', 500, 'INTERNAL', false);
    expect(err.isOperational).toBe(false);
  });

  it('is an instance of Error', () => {
    const err = new AppError('Forbidden', 403, 'FORBIDDEN');
    expect(err).toBeInstanceOf(Error);
  });

  it('is an instance of AppError', () => {
    const err = new AppError('Conflict', 409, 'CONFLICT');
    expect(err).toBeInstanceOf(AppError);
  });

  it('has a proper stack trace', () => {
    const err = new AppError('Server error', 500, 'INTERNAL');
    expect(err.stack).toBeDefined();
    expect(err.stack).toContain('AppError');
  });
});
