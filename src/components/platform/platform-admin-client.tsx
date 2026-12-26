'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  ArrowLeft,
  Building2,
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { DxLogo } from '@/components/layout/dx-logo';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import type { ComplianceMode, ModuleKey, TenantStatus } from '@/db/schema';

interface PlatformTenantRow {
  id: string;
  slug: string;
  displayName: string;
  legalName: string;
  complianceMode: ComplianceMode;
  regulatoryState?: string;
  subscriptionPlan: string;
  billingArrangement?: string;
  status: TenantStatus;
  usersCount?: number;
  branchesCount?: number;
  modules: Array<{ moduleKey: ModuleKey; isEnabled: boolean }>;
}

interface HealthData {
  database: string;
  irdListingApproved: boolean;
  blobStorageConfigured: boolean;
  cronSecretConfigured: boolean;
  recentJobs: Array<{ jobName: string; status: string; startedAt: string; finishedAt: string | null }>;
  timestamp: string;
}

interface ShowcaseAccountRow {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  workspaceSlug: string | null;
  workspaceName: string | null;
  role: string | null;
  activeSessions: number;
}

export function PlatformAdminClient({
  initialTenants,
  adminEmail,
  mfaEnabled: initialMfaEnabled = true,
  mfaRequired = false,
}: {
  initialTenants: PlatformTenantRow[];
  adminEmail: string;
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
}) {
  const router = useRouter();
  const [mfaEnabled, setMfaEnabled] = React.useState(initialMfaEnabled);
  const [mfaSetup, setMfaSetup] = React.useState<{
    base32Secret: string;
    otpauthUrl: string;
    recoveryCodes: string[];
  } | null>(null);
  const [mfaCode, setMfaCode] = React.useState('');
  const [mfaBusy, setMfaBusy] = React.useState(false);
  const [mfaError, setMfaError] = React.useState<string | null>(null);

  const [tab, setTab] = React.useState<'workspaces' | 'onboard' | 'showcase' | 'health'>('workspaces');
  const [tenants, setTenants] = React.useState<PlatformTenantRow[]>(initialTenants);
  const [showcaseAccounts, setShowcaseAccounts] = React.useState<ShowcaseAccountRow[]>([]);
  const [rotatedPassword, setRotatedPassword] = React.useState<{ email: string; password: string } | null>(null);
  const [health, setHealth] = React.useState<HealthData | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const [form, setForm] = React.useState({
    displayName: '',
    legalName: '',
    slug: '',
    businessCategory: 'BANQUET_HOSPITALITY',
    panNumber: '',
    vatRegistered: false,
    address: '',
    phone: '',
    email: '',
    branchName: 'Head Office',
    subscriptionPlan: 'VENUE_PRO',
    billingArrangement: 'SUBSCRIPTION',
    enableVenue: true,
    enablePublicWebsite: false,
    ownerName: '',
    ownerEmail: '',
  });

  async function refreshTenants() {
    const listRes = await fetch('/api/platform/tenants');
    if (listRes.ok) {
      const json = (await listRes.json()) as { tenants: PlatformTenantRow[] };
      setTenants(json.tenants);
    }
  }

  async function loadHealth() {
    const res = await fetch('/api/platform/health');
    if (res.ok) setHealth((await res.json()) as HealthData);
  }

  async function loadShowcase() {
    const res = await fetch('/api/platform/showcase');
    if (res.ok) {
      const json = (await res.json()) as { accounts: ShowcaseAccountRow[] };
      setShowcaseAccounts(json.accounts);
    }
  }

  async function handleShowcaseAction(
    action: 'rotate_password' | 'toggle_active' | 'revoke_sessions',
    userId: string,
  ) {
    setBusyId(`showcase-${userId}`);
    setError(null);
    setRotatedPassword(null);
    try {
      const res = await fetch('/api/platform/showcase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, userId }),
      });
      const json = (await res.json()) as { ok?: boolean; email?: string; newPassword?: string; error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Action failed.');
        return;
      }
      if (json.newPassword && json.email) {
        setRotatedPassword({ email: json.email, password: json.newPassword });
      }
      await loadShowcase();
    } finally {
      setBusyId(null);
    }
  }

  async function startMfaSetup() {
    setMfaBusy(true);
    setMfaError(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'setup' }),
      });
      const json = (await res.json()) as {
        base32Secret?: string;
        otpauthUrl?: string;
        recoveryCodes?: string[];
        error?: string;
      };
      if (!res.ok || !json.base32Secret) {
        setMfaError(json.error ?? 'Could not initialize MFA setup.');
        return;
      }
      setMfaSetup({
        base32Secret: json.base32Secret,
        otpauthUrl: json.otpauthUrl ?? '',
        recoveryCodes: json.recoveryCodes ?? [],
      });
    } finally {
      setMfaBusy(false);
    }
  }

  async function confirmMfaSetup(e: React.FormEvent) {
    e.preventDefault();
    setMfaBusy(true);
    setMfaError(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'confirm', code: mfaCode.trim() }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setMfaError(json.error ?? 'Invalid 6-digit code.');
        return;
      }
      setMfaEnabled(true);
      setMfaSetup(null);
      router.refresh();
    } finally {
      setMfaBusy(false);
    }
  }

  async function toggleModule(tenantId: string, moduleKey: 'venue_banquet' | 'public_venue_site', current: boolean) {
    setBusyId(tenantId);
    try {
      await fetch(`/api/platform/tenants?id=${tenantId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moduleKey, isEnabled: !current }),
      });
      await refreshTenants();
    } finally {
      setBusyId(null);
    }
  }

  async function toggleStatus(tenantId: string, nextStatus: TenantStatus) {
    setBusyId(tenantId);
    try {
      await fetch(`/api/platform/tenants?id=${tenantId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      await refreshTenants();
    } finally {
      setBusyId(null);
    }
  }

  async function handleOnboard(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInviteUrl(null);
    setBusyId('onboard');
    try {
      const res = await fetch('/api/platform/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = (await res.json()) as { ownerInviteUrl?: string | null; error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to onboard workspace.');
        return;
      }
      setInviteUrl(json.ownerInviteUrl ?? null);
      setForm((f) => ({ ...f, displayName: '', legalName: '', slug: '', ownerName: '', ownerEmail: '' }));
      await refreshTenants();
    } finally {
      setBusyId(null);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-[var(--dx-bg)]">
      <header className="border-b border-[var(--dx-border)] bg-[var(--dx-surface)] px-6 h-14 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <DxLogo />
          <Badge tone="neutral">Platform Administration</Badge>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline text-[12px] text-[var(--dx-text-secondary)]">{adminEmail}</span>
          <Button variant="outline" size="sm" onClick={handleLogout}>
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
              DX Creative Studio Console
            </h1>
            <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
              Onboard client businesses, control modules, monitor system health, and enforce regulatory gates.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Workspace Home</span>
            </Link>
          </Button>
        </div>

        <Card className="border-[var(--dx-info-border)] bg-[var(--dx-info-soft)]/50">
          <CardContent className="flex items-start gap-2.5 p-3.5 text-[12.5px] text-[var(--dx-navy)]">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--dx-info)]" />
            <span>
              <strong>Strict financial isolation enforced:</strong> Platform administrators have zero implicit access to tenant invoices, payments, expenses, customers, or bookings.
            </span>
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-1 border-b border-[var(--dx-border)]">
          <button
            type="button"
            onClick={() => setTab('workspaces')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-[13px] font-medium cursor-pointer ${
              tab === 'workspaces' ? 'border-[var(--dx-brand)] text-[var(--dx-brand)]' : 'border-transparent text-[var(--dx-text-secondary)]'
            }`}
          >
            <Building2 className="h-4 w-4" /> Workspaces ({tenants.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('onboard')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-[13px] font-medium cursor-pointer ${
              tab === 'onboard' ? 'border-[var(--dx-brand)] text-[var(--dx-brand)]' : 'border-transparent text-[var(--dx-text-secondary)]'
            }`}
          >
            <Plus className="h-4 w-4" /> Onboard Client
          </button>
          <button
            type="button"
            onClick={() => { setTab('showcase'); void loadShowcase(); }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-[13px] font-medium cursor-pointer ${
              tab === 'showcase' ? 'border-[var(--dx-brand)] text-[var(--dx-brand)]' : 'border-transparent text-[var(--dx-text-secondary)]'
            }`}
          >
            <KeyRound className="h-4 w-4" /> Client Showcase
          </button>
          <button
            type="button"
            onClick={() => { setTab('health'); void loadHealth(); }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-[13px] font-medium cursor-pointer ${
              tab === 'health' ? 'border-[var(--dx-brand)] text-[var(--dx-brand)]' : 'border-transparent text-[var(--dx-text-secondary)]'
            }`}
          >
            <Activity className="h-4 w-4" /> System Health
          </button>
        </div>

        {mfaRequired && !mfaEnabled && (
          <Card className="border-amber-300 bg-amber-50/70">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-amber-950">
                <ShieldCheck className="h-5 w-5 text-amber-700" />
                <span>Mandatory Platform Administrator MFA Setup</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-[13px] text-[var(--dx-navy)]">
              <p>
                Platform administration APIs are locked until Two-Factor Authentication (TOTP MFA) is enrolled on <strong>{adminEmail}</strong>.
              </p>
              {mfaError && (
                <div className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-700">
                  {mfaError}
                </div>
              )}
              {!mfaSetup ? (
                <Button onClick={startMfaSetup} disabled={mfaBusy}>
                  {mfaBusy ? 'Generating Secret...' : 'Begin TOTP MFA Setup'}
                </Button>
              ) : (
                <form onSubmit={confirmMfaSetup} className="space-y-4">
                  <div className="rounded-[6px] border border-[var(--dx-border)] bg-white p-3.5 space-y-2">
                    <div className="text-[12px] font-semibold">1. Add this key to your authenticator app (Google Authenticator / 1Password / Authy):</div>
                    <div className="font-mono text-[13px] select-all break-all rounded bg-[var(--dx-surface-muted)] px-2.5 py-1.5">
                      {mfaSetup.base32Secret}
                    </div>
                    <div className="text-[11px] text-[var(--dx-text-secondary)] break-all">
                      URI: <span className="font-mono">{mfaSetup.otpauthUrl}</span>
                    </div>
                  </div>
                  <div className="rounded-[6px] border border-[var(--dx-border)] bg-white p-3.5 space-y-2">
                    <div className="text-[12px] font-semibold">2. Save these single-use recovery codes securely offline:</div>
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[12px]">
                      {mfaSetup.recoveryCodes.map((c) => (
                        <div key={c} className="rounded bg-[var(--dx-surface-muted)] px-2 py-1">{c}</div>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="space-y-1">
                      <Label htmlFor="mfa-code">3. Enter 6-digit verification code</Label>
                      <Input
                        id="mfa-code"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value)}
                        placeholder="123456"
                        maxLength={8}
                        required
                      />
                    </div>
                    <Button type="submit" disabled={mfaBusy}>
                      {mfaBusy ? 'Verifying...' : 'Verify & Unlock Console'}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        )}

        {tab === 'workspaces' && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--dx-brand)]" />
                <span>Registered Client Workspaces</span>
              </CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5">Workspace</th>
                    <th className="px-4 py-2.5">Plan / Billing</th>
                    <th className="px-4 py-2.5">Regulatory</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Modules</th>
                    <th className="px-4 py-2.5">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dx-border)]">
                  {tenants.map((t) => {
                    const venueOn = Boolean(t.modules.find((m) => m.moduleKey === 'venue_banquet')?.isEnabled);
                    const webOn = Boolean(t.modules.find((m) => m.moduleKey === 'public_venue_site')?.isEnabled);
                    return (
                      <tr key={t.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[var(--dx-navy)]">{t.displayName}</div>
                          <div className="text-[11.5px] text-[var(--dx-text-secondary)] font-mono">{t.slug}</div>
                        </td>
                        <td className="px-4 py-3 text-[12px]">
                          <div>{t.subscriptionPlan}</div>
                          <div className="text-[var(--dx-text-muted)]">{t.billingArrangement ?? 'SUBSCRIPTION'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={t.complianceMode === 'IRD_LIVE' ? 'success' : 'info'}>
                            {t.regulatoryState ?? 'DOCUMENT_PREP'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={t.status === 'ACTIVE' ? 'success' : 'danger'}>{t.status}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              variant={venueOn ? 'outlineBrand' : 'outline'}
                              size="sm"
                              disabled={busyId === t.id}
                              onClick={() => toggleModule(t.id, 'venue_banquet', venueOn)}
                            >
                              Venue: {venueOn ? 'On' : 'Off'}
                            </Button>
                            <Button
                              variant={webOn ? 'outlineBrand' : 'outline'}
                              size="sm"
                              disabled={busyId === t.id}
                              onClick={() => toggleModule(t.id, 'public_venue_site', webOn)}
                            >
                              Site: {webOn ? 'On' : 'Off'}
                            </Button>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {t.status === 'ACTIVE' ? (
                            <Button variant="outline" size="sm" disabled={busyId === t.id} onClick={() => toggleStatus(t.id, 'SUSPENDED')}>
                              Suspend
                            </Button>
                          ) : (
                            <Button variant="outlineBrand" size="sm" disabled={busyId === t.id} onClick={() => toggleStatus(t.id, 'ACTIVE')}>
                              Activate
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {tab === 'onboard' && (
          <Card>
            <CardHeader>
              <CardTitle>Onboard New Clean Business Workspace</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {error && (
                <div className="rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] p-3 text-[12.5px] text-[var(--dx-danger)]">
                  {error}
                </div>
              )}
              {inviteUrl && (
                <div className="rounded-[6px] border border-[var(--dx-brand)]/30 bg-[var(--dx-brand-soft)] p-3.5 text-[12.5px] text-[var(--dx-brand)] space-y-1.5">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="h-4 w-4" /> Workspace created (zero fictional records).
                  </div>
                  <p>Share this single-use owner setup link securely (expires in 48 hours):</p>
                  <code className="block break-all rounded bg-[var(--dx-surface)] p-2 font-mono text-[11.5px] text-[var(--dx-navy)]">
                    {inviteUrl}
                  </code>
                </div>
              )}
              <form onSubmit={handleOnboard} className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div><Label>Trading / Display Name *</Label><Input required value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></div>
                <div><Label>Registered Legal Name *</Label><Input required value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} /></div>
                <div><Label>Workspace Slug (URL) *</Label><Input required pattern="[a-z0-9-]+" placeholder="royal-orchid-banquet" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} /></div>
                <div><Label>Business Category</Label><Input value={form.businessCategory} onChange={(e) => setForm({ ...form, businessCategory: e.target.value })} /></div>
                <div><Label>PAN / VAT Number</Label><Input value={form.panNumber} onChange={(e) => setForm({ ...form, panNumber: e.target.value })} /></div>
                <div><Label>Default Branch Name</Label><Input value={form.branchName} onChange={(e) => setForm({ ...form, branchName: e.target.value })} /></div>
                <div><Label>Plan Name</Label><Input value={form.subscriptionPlan} onChange={(e) => setForm({ ...form, subscriptionPlan: e.target.value })} /></div>
                <div>
                  <Label>Billing Arrangement</Label>
                  <SelectNative value={form.billingArrangement} onChange={(e) => setForm({ ...form, billingArrangement: e.target.value })}>
                    <option value="SUBSCRIPTION">Recurring Subscription</option>
                    <option value="ONE_TIME_LICENSE">One-Time License</option>
                    <option value="ANNUAL_MAINTENANCE">Annual Maintenance</option>
                  </SelectNative>
                </div>
                <div><Label>Initial Owner Full Name *</Label><Input required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} /></div>
                <div><Label>Initial Owner Email *</Label><Input type="email" required value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} /></div>
                <div className="flex flex-wrap gap-5 md:col-span-2 pt-1 text-[13px]">
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={form.vatRegistered} onChange={(e) => setForm({ ...form, vatRegistered: e.target.checked })} className="accent-[var(--dx-brand)]" />
                    VAT Registered
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={form.enableVenue} onChange={(e) => setForm({ ...form, enableVenue: e.target.checked })} className="accent-[var(--dx-brand)]" />
                    Enable Venue &amp; Banquet Module
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={form.enablePublicWebsite} onChange={(e) => setForm({ ...form, enablePublicWebsite: e.target.checked })} className="accent-[var(--dx-brand)]" />
                    Enable Public Venue Website
                  </label>
                </div>
                <div className="md:col-span-2 flex justify-end">
                  <Button type="submit" disabled={busyId === 'onboard'}>
                    <KeyRound className="h-4 w-4" />
                    <span>{busyId === 'onboard' ? 'Onboarding...' : 'Create Workspace & Generate Invite'}</span>
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {tab === 'showcase' && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[var(--dx-brand)]" />
                <span>Restricted Client Showcase Account</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-[13px]">
              <p className="text-[var(--dx-text-secondary)]">
                Showcase accounts are strictly read-only, isolated to fictional demonstration workspaces, and blocked from Platform Administration, billing mutation, password changes, and CBMS/regulatory settings.
              </p>
              {error && (
                <div className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-700">
                  {error}
                </div>
              )}
              {rotatedPassword && (
                <div className="rounded-[6px] border border-emerald-200 bg-emerald-50 p-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-emerald-900">
                    <CheckCircle2 className="h-4 w-4" /> New shareable password generated (shown once — copy now):
                  </div>
                  <div className="text-[12px] text-emerald-900">Account: <strong>{rotatedPassword.email}</strong></div>
                  <div className="font-mono text-[13px] select-all rounded bg-white px-2.5 py-1.5 border border-emerald-200">
                    {rotatedPassword.password}
                  </div>
                </div>
              )}
              {showcaseAccounts.length === 0 ? (
                <p className="text-[var(--dx-text-secondary)]">No showcase account configured yet.</p>
              ) : (
                <div className="divide-y divide-[var(--dx-border)] rounded-[6px] border border-[var(--dx-border)]">
                  {showcaseAccounts.map((acc) => (
                    <div key={acc.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 font-semibold text-[var(--dx-navy)]">
                          <span>{acc.email}</span>
                          <Badge tone={acc.isActive ? 'success' : 'danger'}>
                            {acc.isActive ? 'Active' : 'Disabled'}
                          </Badge>
                        </div>
                        <div className="text-[12px] text-[var(--dx-text-secondary)]">
                          Workspace: {acc.workspaceName ?? 'Unassigned'} ({acc.role ?? 'N/A'}) · Active sessions: {acc.activeSessions}
                        </div>
                        {acc.lastLoginAt && (
                          <div className="text-[11.5px] text-[var(--dx-text-muted)]">
                            Last sign-in: {new Date(acc.lastLoginAt).toLocaleString()}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === `showcase-${acc.id}`}
                          onClick={() => handleShowcaseAction('rotate_password', acc.id)}
                        >
                          Rotate Password
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === `showcase-${acc.id}`}
                          onClick={() => handleShowcaseAction('revoke_sessions', acc.id)}
                        >
                          Revoke Sessions
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === `showcase-${acc.id}`}
                          onClick={() => handleShowcaseAction('toggle_active', acc.id)}
                        >
                          {acc.isActive ? 'Disable' : 'Enable'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {tab === 'health' && (
          <Card>
            <CardHeader><CardTitle>Platform Health &amp; Compliance Gates</CardTitle></CardHeader>
            <CardContent className="space-y-4 text-[13px]">
              {!health ? (
                <p className="text-[var(--dx-text-secondary)]">Loading health diagnostics...</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-[6px] border border-[var(--dx-border)] p-3">
                      <div className="text-[11px] uppercase text-[var(--dx-text-muted)]">Database</div>
                      <div className="mt-1 font-semibold text-[var(--dx-brand)]">{health.database}</div>
                    </div>
                    <div className="rounded-[6px] border border-[var(--dx-border)] p-3">
                      <div className="text-[11px] uppercase text-[var(--dx-text-muted)]">IRD Listing Gate</div>
                      <div className="mt-1 font-semibold text-[var(--dx-navy)]">{health.irdListingApproved ? 'OPEN' : 'LOCKED (Safe)'}</div>
                    </div>
                    <div className="rounded-[6px] border border-[var(--dx-border)] p-3">
                      <div className="text-[11px] uppercase text-[var(--dx-text-muted)]">Cloud Object Storage</div>
                      <div className="mt-1 font-semibold text-[var(--dx-navy)]">{health.blobStorageConfigured ? 'Vercel Blob' : 'Local Dev Fallback'}</div>
                    </div>
                    <div className="rounded-[6px] border border-[var(--dx-border)] p-3">
                      <div className="text-[11px] uppercase text-[var(--dx-text-muted)]">Scheduler Secret</div>
                      <div className="mt-1 font-semibold text-[var(--dx-navy)]">{health.cronSecretConfigured ? 'Configured' : 'Missing'}</div>
                    </div>
                  </div>
                  <div>
                    <div className="mb-2 text-[12px] font-semibold text-[var(--dx-navy)]">Recent Scheduled Maintenance Runs</div>
                    {health.recentJobs.length === 0 ? (
                      <p className="text-[12.5px] text-[var(--dx-text-secondary)]">No scheduled jobs executed yet.</p>
                    ) : (
                      <div className="divide-y divide-[var(--dx-border)] rounded-[6px] border border-[var(--dx-border)]">
                        {health.recentJobs.map((j, idx) => (
                          <div key={idx} className="flex items-center justify-between px-3 py-2 text-[12.5px]">
                            <span className="font-mono">{j.jobName}</span>
                            <span>{new Date(j.startedAt).toLocaleString()}</span>
                            <Badge tone={j.status === 'COMPLETED' ? 'success' : 'danger'}>{j.status}</Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}
