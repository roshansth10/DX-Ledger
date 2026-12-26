'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, Lock, ShieldCheck } from 'lucide-react';
import { DxLogo } from '@/components/layout/dx-logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mfaStep, setMfaStep] = React.useState(params.get('mfa') === '1');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [totpCode, setTotpCode] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json()) as {
        error?: string;
        mfaRequired?: boolean;
        redirectTo?: string;
      };
      if (!res.ok) {
        setError(json.error ?? 'Sign-in failed');
        return;
      }
      if (json.mfaRequired) {
        setMfaStep(true);
        return;
      }
      router.push(json.redirectTo ?? '/');
      router.refresh();
    } catch {
      setError('Unable to reach server. Check your connection.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMfaVerify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/mfa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: totpCode }),
      });
      const json = (await res.json()) as { error?: string; redirectTo?: string };
      if (!res.ok) {
        setError(json.error ?? 'Verification failed');
        return;
      }
      router.push(json.redirectTo ?? '/');
      router.refresh();
    } catch {
      setError('Unable to reach server.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--dx-bg)] px-4 py-10">
      <div className="w-full max-w-[400px] space-y-6">
        <div className="flex flex-col items-center text-center">
          <DxLogo />
          <h1 className="mt-4 text-[20px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            {mfaStep ? 'Two-factor verification' : 'Sign in to your workspace'}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--dx-text-secondary)]">
            {mfaStep
              ? 'Enter the 6-digit code from your authenticator app or a recovery code.'
              : 'Universal billing and business operations for Nepal.'}
          </p>
        </div>

        <Card>
          <CardContent className="p-5">
            {error && (
              <div className="mb-4 flex items-start gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3 py-2 text-[12.5px] text-[var(--dx-danger)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {!mfaStep ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="email">Work email</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="name@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    <Link href="/forgot-password" className="text-[12px] font-medium text-[var(--dx-brand)] hover:underline">
                      Forgot password?
                    </Link>
                  </div>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full" size="lg" disabled={submitting}>
                  <Lock className="h-4 w-4" />
                  <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
                </Button>
              </form>
            ) : (
              <form onSubmit={handleMfaVerify} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="totp">Verification code</Label>
                  <Input
                    id="totp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="000000"
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    className="text-center font-mono text-[16px] tracking-[0.2em]"
                  />
                </div>
                <Button type="submit" className="w-full" size="lg" disabled={submitting}>
                  <ShieldCheck className="h-4 w-4" />
                  <span>{submitting ? 'Verifying...' : 'Verify & continue'}</span>
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        <p className="text-center text-[11.5px] text-[var(--dx-text-secondary)]">
          DX Ledger by DX Creative Studio
        </p>
      </div>
    </div>
  );
}
