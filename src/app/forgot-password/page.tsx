'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { DxLogo } from '@/components/layout/dx-logo';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const json = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Request failed');
        return;
      }
      setMessage(json.message ?? 'If an account matches, a reset link has been queued.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--dx-bg)] px-4 py-10">
      <div className="w-full max-w-[400px] space-y-6">
        <div className="flex flex-col items-center text-center">
          <DxLogo />
          <h1 className="mt-4 text-[20px] font-semibold text-[var(--dx-navy)]">Password recovery</h1>
          <p className="mt-1 text-[13px] text-[var(--dx-text-secondary)]">
            Enter your work email to request a single-use password reset link.
          </p>
        </div>
        <Card>
          <CardContent className="p-5">
            {error && (
              <div className="mb-4 flex items-start gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] p-3 text-[12.5px] text-[var(--dx-danger)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {message ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2 rounded-[6px] border border-[var(--dx-brand)]/30 bg-[var(--dx-brand-soft)] p-3 text-[12.5px] text-[var(--dx-brand)]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{message}</span>
                </div>
                <Link href="/login" className="block text-center text-[12.5px] font-medium text-[var(--dx-brand)] hover:underline">
                  Return to sign in
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="fp-email">Work email</Label>
                  <Input id="fp-email" type="email" required placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? 'Submitting...' : 'Request reset link'}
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
