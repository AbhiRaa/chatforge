import { describe, it, expect } from 'vitest';
import { canWrite, canManageTeam, canManageWorkspace } from '../lib/role-helpers.js';

describe('canWrite (member writer tier)', () => {
  it('allows owner', () => {
    expect(canWrite('owner')).toBe(true);
  });
  it('allows admin', () => {
    expect(canWrite('admin')).toBe(true);
  });
  it('allows member', () => {
    expect(canWrite('member')).toBe(true);
  });
  it('rejects viewer', () => {
    expect(canWrite('viewer')).toBe(false);
  });
  it('rejects undefined role', () => {
    expect(canWrite(undefined)).toBe(false);
  });
  it('rejects null role', () => {
    expect(canWrite(null)).toBe(false);
  });
  it('rejects unknown role strings', () => {
    expect(canWrite('superuser')).toBe(false);
    expect(canWrite('')).toBe(false);
  });
});

describe('canManageTeam (team + API keys tier)', () => {
  it('allows owner', () => {
    expect(canManageTeam('owner')).toBe(true);
  });
  it('allows admin', () => {
    expect(canManageTeam('admin')).toBe(true);
  });
  it('rejects member', () => {
    expect(canManageTeam('member')).toBe(false);
  });
  it('rejects viewer', () => {
    expect(canManageTeam('viewer')).toBe(false);
  });
  it('rejects undefined', () => {
    expect(canManageTeam(undefined)).toBe(false);
  });
});

describe('canManageWorkspace (owner-only)', () => {
  it('allows owner', () => {
    expect(canManageWorkspace('owner')).toBe(true);
  });
  it('rejects admin', () => {
    expect(canManageWorkspace('admin')).toBe(false);
  });
  it('rejects member', () => {
    expect(canManageWorkspace('member')).toBe(false);
  });
  it('rejects viewer', () => {
    expect(canManageWorkspace('viewer')).toBe(false);
  });
});
