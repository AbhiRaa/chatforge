/**
 * Role hierarchy for dashboard UI gating. Must stay aligned with the server
 * middleware: owner > admin > member > viewer.
 *
 * - canWrite: the role can edit content/config (widget, knowledge, webhook URL,
 *   bot schedule, lead review, …). Everyone except viewer.
 * - canManageTeam: the role can invite/remove members, rotate API keys.
 *   Owner and admin only.
 * - canManageWorkspace: the role can delete/restore the workspace, change
 *   billing. Owner only.
 *
 * Server is always the authoritative gate. These helpers exist solely to hide
 * affordances that would otherwise 403 on submit, giving viewers a clean
 * read-only UI rather than buttons that fail.
 */

export type Role = 'owner' | 'admin' | 'member' | 'viewer';

export function canWrite(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'member';
}

export function canManageTeam(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export function canManageWorkspace(role: string | null | undefined): boolean {
  return role === 'owner';
}
