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

function ResetPasswordInner() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError('Missing password reset token.');
      return;
    }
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
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to reset password.');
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
      <div className="w-full max-w-[400px] space-y-6">
        <div className="flex flex-col items-center text-center">
          <DxLogo />
          <h1 className="mt-4 text-[20px] font-semibold text-[var(--dx-navy)]">Set a new password</h1>
        </div>
        <Card>
          <CardContent className="p-5">
            {done ? (
              <div className="flex items-start gap-2 text-[13px] text-[var(--dx-brand)]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Password updated and all prior sessions revoked. Redirecting...</span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {error && (
                  <div className="flex items-start gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] p-2.5 text-[12.5px] text-[var(--dx-danger)]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="rp-pw">New password (min 10 characters)</Label>
                  <Input id="rp-pw" type="password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rp-confirm">Confirm password</Label>
                  <Input id="rp-confirm" type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                </div>
                <Button type="submit" className="w-full" disabled={busy}>
                  <Lock className="h-4 w-4" />
                  <span>{busy ? 'Updating...' : 'Reset password'}</span>
                </Button>
                <Link href="/login" className="block text-center text-[12.5px] text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)]">
                  Back to sign in
                </Link>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPasswordInner />
    </Suspense>
  );
}
