'use client';

import * as React from 'react';
import { UserPlus, ShieldOff, LogOut, X, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

export interface MemberRow {
  membershipId: string;
  userId: string;
  fullName: string;
  email: string;
  role: 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN_EVENT_STAFF';
  isActive: boolean;
  lastLoginAt: string | null;
}

export function UsersClient({
  initialMembers,
  currentUserId,
}: {
  initialMembers: MemberRow[];
  currentUserId: string;
}) {
  const [members, setMembers] = React.useState(initialMembers);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [form, setForm] = React.useState({
    fullName: '',
    email: '',
    password: '',
    role: 'CASHIER' as MemberRow['role'],
  });

  async function refresh() {
    const res = await fetch('/api/settings/users');
    if (res.ok) {
      const json = (await res.json()) as { members: MemberRow[] };
      setMembers(json.members);
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/settings/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to add user.');
        return;
      }
      setModalOpen(false);
      setForm({ fullName: '', email: '', password: '', role: 'CASHIER' });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function updateMember(
    membershipId: string,
    patch: { role?: MemberRow['role']; isActive?: boolean; revokeSessions?: boolean },
  ) {
    setError(null);
    const res = await fetch('/api/settings/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ membershipId, ...patch }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(json.error ?? 'Update failed.');
      return;
    }
    await refresh();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Users &amp; Permissions
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
            Server-enforced RBAC roles, account status, and active session revocation.
          </p>
        </div>
        <Button onClick={() => { setError(null); setModalOpen(true); }}>
          <UserPlus className="h-4 w-4" /> Add user
        </Button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3.5 py-2 text-[13px] text-[var(--dx-danger)]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Workspace Members ({members.length})</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Email</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Last Login</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {members.map((m) => (
                <tr key={m.membershipId}>
                  <td className="px-4 py-2.5 font-medium text-[var(--dx-navy)]">
                    {m.fullName}
                    {m.userId === currentUserId && (
                      <span className="ml-1.5 text-[11px] text-[var(--dx-text-muted)]">(You)</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-[var(--dx-text-secondary)]">{m.email}</td>
                  <td className="px-4 py-2.5">
                    <SelectNative
                      value={m.role}
                      onChange={(e) =>
                        void updateMember(m.membershipId, {
                          role: e.target.value as MemberRow['role'],
                        })
                      }
                      className="h-8 w-44 text-[12px]"
                      aria-label={`Role for ${m.email}`}
                    >
                      <option value="OWNER">Owner</option>
                      <option value="MANAGER">Manager</option>
                      <option value="CASHIER">Cashier</option>
                      <option value="KITCHEN_EVENT_STAFF">Kitchen / Event Staff</option>
                    </SelectNative>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={m.isActive ? 'success' : 'danger'}>
                      {m.isActive ? 'Active' : 'Disabled'}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-[12px] text-[var(--dx-text-secondary)] tabular-nums">
                    {m.lastLoginAt ? m.lastLoginAt.slice(0, 16).replace('T', ' ') : 'Never'}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void updateMember(m.membershipId, { revokeSessions: true })}
                        title="Revoke active sessions"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void updateMember(m.membershipId, { isActive: !m.isActive })}
                        title={m.isActive ? 'Deactivate user' : 'Reactivate user'}
                      >
                        <ShieldOff className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle>Add workspace user</CardTitle>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[var(--dx-text-secondary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleInvite} className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="uName">Full name *</Label>
                  <Input
                    id="uName"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="uEmail">Work email *</Label>
                  <Input
                    id="uEmail"
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="uRole">Role *</Label>
                  <SelectNative
                    id="uRole"
                    value={form.role}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, role: e.target.value as MemberRow['role'] }))
                    }
                  >
                    <option value="CASHIER">Cashier</option>
                    <option value="MANAGER">Manager</option>
                    <option value="OWNER">Owner</option>
                    <option value="KITCHEN_EVENT_STAFF">Kitchen / Event Staff</option>
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="uPass">Temporary password (min 10 chars) *</Label>
                  <Input
                    id="uPass"
                    type="password"
                    minLength={10}
                    required
                    value={form.password}
                    onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy ? 'Creating...' : 'Create user'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
