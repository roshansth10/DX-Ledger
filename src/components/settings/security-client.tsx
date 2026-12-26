'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, AlertCircle, Check, LogOut } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

export function SecurityClient({ initialMfaEnabled }: { initialMfaEnabled: boolean }) {
  const router = useRouter();
  const [mfaEnabled, setMfaEnabled] = React.useState(initialMfaEnabled);
  const [setupData, setSetupData] = React.useState<{
    base32Secret: string;
    otpauthUrl: string;
    recoveryCodes: string[];
  } | null>(null);
  const [code, setCode] = React.useState('');
  const [pwForm, setPwForm] = React.useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [msg, setMsg] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (pwForm.newPassword.length < 10) {
      setMsg({ type: 'err', text: 'New password must be at least 10 characters.' });
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setMsg({ type: 'err', text: 'New passwords do not match.' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMsg({ type: 'err', text: json.error ?? 'Failed to change password.' });
        return;
      }
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setMsg({ type: 'ok', text: 'Password updated and other active sessions revoked.' });
    } finally {
      setBusy(false);
    }
  }

  async function startSetup() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'setup' }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMsg({ type: 'err', text: json.error ?? 'Could not initialize MFA' });
        return;
      }
      setSetupData(json);
    } finally {
      setBusy(false);
    }
  }

  async function confirmAction(action: 'confirm' | 'disable') {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, code }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMsg({ type: 'err', text: json.error ?? 'Verification failed' });
        return;
      }
      setMfaEnabled(Boolean(json.enabled));
      setSetupData(null);
      setCode('');
      setMsg({
        type: 'ok',
        text: action === 'confirm' ? 'Two-factor authentication enabled.' : 'Two-factor authentication disabled.',
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function revokeAllSessions() {
    setBusy(true);
    try {
      const res = await fetch('/api/auth/sessions/revoke-all', { method: 'POST' });
      if (res.ok) {
        router.push('/login');
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
          Security &amp; MFA
        </h1>
        <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
          Manage TOTP two-factor authentication and active database-backed sessions.
        </p>
      </div>

      {msg && (
        <div
          className={
            msg.type === 'ok'
              ? 'flex items-center gap-2 rounded-[6px] border border-[#bfe3d0] bg-[var(--dx-brand-soft)] px-3.5 py-2.5 text-[13px] text-[var(--dx-brand)]'
              : 'flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3.5 py-2.5 text-[13px] text-[var(--dx-danger)]'
          }
        >
          {msg.type === 'ok' ? <Check className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--dx-brand)]" />
            <span>Authenticator App (TOTP)</span>
          </CardTitle>
          <Badge tone={mfaEnabled ? 'success' : 'neutral'}>
            {mfaEnabled ? 'Enabled' : 'Not enabled'}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4 text-[13px]">
          {!mfaEnabled && !setupData && (
            <div className="space-y-3">
              <p className="text-[var(--dx-text-secondary)]">
                Add an extra layer of protection to your account using Google Authenticator, 1Password, or any RFC 6238 app.
              </p>
              <Button onClick={startSetup} disabled={busy}>
                Enable two-factor authentication
              </Button>
            </div>
          )}

          {setupData && (
            <div className="space-y-4">
              <div className="rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface-muted)] p-3 space-y-2">
                <div className="text-[12px] font-semibold text-[var(--dx-navy)]">
                  Manual Setup Key
                </div>
                <code className="block break-all font-mono text-[13px] text-[var(--dx-brand)]">
                  {setupData.base32Secret}
                </code>
              </div>

              <div className="rounded-[6px] border border-[var(--dx-border)] p-3 space-y-2">
                <div className="text-[12px] font-semibold text-[var(--dx-navy)]">
                  Save Recovery Codes (shown once)
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[12px] text-[var(--dx-text-secondary)] sm:grid-cols-4">
                  {setupData.recoveryCodes.map((rc) => (
                    <span key={rc} className="rounded bg-[var(--dx-surface-muted)] px-2 py-1 text-center">
                      {rc}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <Label htmlFor="mfaConfirm">Enter 6-digit code to activate</Label>
                  <Input
                    id="mfaConfirm"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="000000"
                    className="font-mono"
                  />
                </div>
                <Button onClick={() => confirmAction('confirm')} disabled={busy}>
                  Verify &amp; activate
                </Button>
              </div>
            </div>
          )}

          {mfaEnabled && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="mfaDisable">Enter current 6-digit code to disable MFA</Label>
                <Input
                  id="mfaDisable"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="000000"
                  className="font-mono"
                />
              </div>
              <Button variant="danger" onClick={() => confirmAction('disable')} disabled={busy}>
                Disable MFA
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Change Password</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleChangePassword} className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="curPw">Current password</Label>
              <Input
                id="curPw"
                type="password"
                required
                value={pwForm.currentPassword}
                onChange={(e) => setPwForm((f) => ({ ...f, currentPassword: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="newPw">New password (min 10)</Label>
              <Input
                id="newPw"
                type="password"
                required
                minLength={10}
                value={pwForm.newPassword}
                onChange={(e) => setPwForm((f) => ({ ...f, newPassword: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confPw">Confirm new password</Label>
              <Input
                id="confPw"
                type="password"
                required
                value={pwForm.confirmPassword}
                onChange={(e) => setPwForm((f) => ({ ...f, confirmPassword: e.target.value }))}
              />
            </div>
            <div className="sm:col-span-3 flex justify-end">
              <Button type="submit" disabled={busy}>Update password</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Active Sessions</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Immediately revoke all database-backed sessions across every browser and device.
          </p>
          <Button variant="outline" onClick={revokeAllSessions} disabled={busy}>
            <LogOut className="h-4 w-4" />
            <span>Revoke all sessions</span>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
