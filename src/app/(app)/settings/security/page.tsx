import React from 'react';
import { redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { SecurityClient } from '@/components/settings/security-client';

export default async function SecurityPage() {
  const ctx = await getAuthContext();
  if (!ctx) redirect('/login');
  return <SecurityClient initialMfaEnabled={ctx.mfaEnabled} />;
}
