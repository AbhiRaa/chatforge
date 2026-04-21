import { z } from 'zod';
import { strongPasswordSchema } from '../auth/auth.schema.js';

// Viewer is read-only; owner is created at tenant onboarding and never set via
// invite, so the invite endpoints only accept admin/member/viewer.
export const InvitableRoleSchema = z.enum(['admin', 'member', 'viewer']);
export type InvitableRole = z.infer<typeof InvitableRoleSchema>;

export const InviteMemberSchema = z.object({
  email: z.string().email().trim().toLowerCase(),
  role: InvitableRoleSchema,
});
export type InviteMemberInput = z.infer<typeof InviteMemberSchema>;

export const UpdateInviteSchema = z.object({
  role: InvitableRoleSchema,
});
export type UpdateInviteInput = z.infer<typeof UpdateInviteSchema>;

export const UpdateMemberSchema = z.object({
  role: InvitableRoleSchema,
});
export type UpdateMemberInput = z.infer<typeof UpdateMemberSchema>;

export const AcceptInviteSchema = z.object({
  token: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  password: strongPasswordSchema,
});
export type AcceptInviteInput = z.infer<typeof AcceptInviteSchema>;
