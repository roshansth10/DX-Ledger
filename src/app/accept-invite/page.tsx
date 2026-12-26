'use client';

import * as React from 'react';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Lock } from 'lucide-react';
import { DxLogo } from '@/components/layout/dx-logo';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

function AcceptInviteInner() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [info, setInfo] = React.useState<{ email: string; fullName: string } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!token) {
      setError('Missing invitation token.');
      setLoading(false);
      return;
    }
    fetch(`/api/auth/accept-invite?token=${encodeURIComponent(token)}`)
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok || !j.valid) setError(j.error ?? 'Invitation link is invalid or expired.');
        else setInfo({ email: j.email, fullName: j.fullName });
      })
      .catch(() => setError('Unable to verify invitation link.'))
      .finally(() => setLoading(false));
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 10) {
      setError('Password must be at least 10 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/accept-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to activate account.');
        return;
      }
      setDone(true);
      setTimeout(() => router.push('/login'), 1500);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--dx-bg)] px-4 py-10">
      <div className="w-full max-w-[420px] space-y-6">
        <div className="flex flex-col items-center text-center">
          <DxLogo />
          <h1 className="mt-4 text-[20px] font-semibold text-[var(--dx-navy)]">
            Activate your account
          </h1>
          <p className="mt-1 text-[13px] text-[var(--dx-text-secondary)]">
            Set a strong password to access your DX Ledger workspace.
          </p>
        </div>
        <Card>
          <CardContent className="p-5">
            {loading ? (
              <p className="text-[13px] text-[var(--dx-text-secondary)]">Verifying invitation...</p>
            ) : done ? (
              <div className="flex items-start gap-2.5 text-[13px] text-[var(--dx-brand)]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Account activated! Redirecting to sign in...</span>
              </div>
            ) : error && !info ? (
              <div className="space-y-3">
                <div className="flex items-start gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] p-3 text-[12.5px] text-[var(--dx-danger)]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
                <Link href="/login" className="block text-center text-[12.5px] font-medium text-[var(--dx-brand)] hover:underline">
                  Back to sign in
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {error && (
                  <div className="flex items-start gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] p-2.5 text-[12.5px] text-[var(--dx-danger)]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
                <div className="rounded-[6px] bg-[var(--dx-surface-muted)] p-3 text-[12.5px]">
                  <div className="font-medium text-[var(--dx-navy)]">{info?.fullName}</div>
                  <div className="text-[var(--dx-text-secondary)]">{info?.email}</div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-pw">New password (min 10 characters)</Label>
                  <Input id="new-pw" type="password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm-pw">Confirm password</Label>
                  <Input id="confirm-pw" type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                </div>
                <Button type="submit" className="w-full" size="lg" disabled={busy}>
                  <Lock className="h-4 w-4" />
                  <span>{busy ? 'Activating...' : 'Set password & activate'}</span>
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense>
      <AcceptInviteInner />
    </Suspense>
  );
}
