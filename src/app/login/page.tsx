import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { LoginForm } from '@/components/auth/login-form';

export default async function LoginPage() {
  const ctx = await getAuthContext();
  if (ctx && !ctx.mfaPending) {
    redirect(ctx.isPlatformAdmin && !ctx.tenantId ? '/platform-admin' : '/');
  }
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
