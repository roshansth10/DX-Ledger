'use client';

import * as React from 'react';
import { Check, AlertCircle, ShieldAlert } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr } from '@/lib/money';
import type { AdvanceTaxPolicy, ComplianceMode, ModuleKey, NumberFormat } from '@/db/schema';

interface BusinessSettingsClientProps {
  initialTenant: {
    displayName: string;
    legalName: string;
    panNumber: string | null;
    vatRegistered: boolean;
    address: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
    numberFormat: NumberFormat;
    complianceMode: ComplianceMode;
    advanceTaxPolicy: AdvanceTaxPolicy;
  };
  modules: Array<{ moduleKey: ModuleKey; isEnabled: boolean }>;
}

const MODULE_LABELS: Record<ModuleKey, string> = {
  core_billing: 'Universal Billing System',
  venue_banquet: 'Venue & Banquet Management',
  public_venue_site: 'Public Venue Website',
  retail_pos: 'Retail & Wholesale (Future)',
  hotel_resort: 'Hotel & Resort (Future)',
  service_pro: 'Service Businesses (Future)',
};

export function BusinessSettingsClient({
  initialTenant,
  modules,
}: BusinessSettingsClientProps) {
  const [form, setForm] = React.useState({
    displayName: initialTenant.displayName,
    legalName: initialTenant.legalName,
    panNumber: initialTenant.panNumber ?? '',
    vatRegistered: initialTenant.vatRegistered,
    address: initialTenant.address ?? '',
    phone: initialTenant.phone ?? '',
    email: initialTenant.email ?? '',
    website: initialTenant.website ?? '',
    numberFormat: initialTenant.numberFormat,
    advanceTaxPolicy: initialTenant.advanceTaxPolicy,
  });
  const [saving, setSaving] = React.useState(false);
  const [status, setStatus] = React.useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch('/api/settings/business', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setStatus({ type: 'err', msg: json.error ?? 'Could not save settings' });
        return;
      }
      setStatus({ type: 'ok', msg: 'Business settings saved and recorded in audit log.' });
    } catch {
      setStatus({ type: 'err', msg: 'Network error while saving settings.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Business Settings
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
            Identity, PAN/VAT configuration, number formatting, and active modules.
          </p>
        </div>
        <Badge tone={initialTenant.complianceMode === 'DEMO' ? 'info' : 'success'}>
          Mode: {initialTenant.complianceMode}
        </Badge>
      </div>

      {status && (
        <div
          className={
            status.type === 'ok'
              ? 'flex items-center gap-2 rounded-[6px] border border-[#bfe3d0] bg-[var(--dx-brand-soft)] px-3.5 py-2.5 text-[13px] text-[var(--dx-brand)]'
              : 'flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3.5 py-2.5 text-[13px] text-[var(--dx-danger)]'
          }
        >
          {status.type === 'ok' ? <Check className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          <span>{status.msg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Company Profile</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="displayName">Display Name *</Label>
              <Input
                id="displayName"
                required
                value={form.displayName}
                onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="legalName">Legal Registered Name *</Label>
              <Input
                id="legalName"
                required
                value={form.legalName}
                onChange={(e) => setForm((f) => ({ ...f, legalName: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="panNumber">PAN / VAT Number</Label>
              <Input
                id="panNumber"
                value={form.panNumber}
                onChange={(e) => setForm((f) => ({ ...f, panNumber: e.target.value }))}
                placeholder="609845123"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="phone">Phone</Label>
              <Input
                id="phone"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="address">Address</Label>
              <Input
                id="address"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email">Business Email</Label>
              <Input
                id="email"
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="website">Website</Label>
              <Input
                id="website"
                value={form.website}
                onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tax &amp; Localization Preferences</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="numberFormat">Monetary Number Grouping</Label>
              <SelectNative
                id="numberFormat"
                value={form.numberFormat}
                onChange={(e) =>
                  setForm((f) => ({ ...f, numberFormat: e.target.value as NumberFormat }))
                }
              >
                <option value="SOUTH_ASIA">South Asian (1,20,000.00)</option>
                <option value="INTERNATIONAL">International (120,000.00)</option>
              </SelectNative>
              <p className="text-[11.5px] text-[var(--dx-text-secondary)] tabular-nums">
                Preview: NPR {formatNpr(56500000n, { grouping: form.numberFormat })}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="advanceTaxPolicy">Advance Tax-Point Policy</Label>
              <SelectNative
                id="advanceTaxPolicy"
                value={form.advanceTaxPolicy}
                onChange={(e) =>
                  setForm((f) => ({ ...f, advanceTaxPolicy: e.target.value as AdvanceTaxPolicy }))
                }
              >
                <option value="NON_TAXABLE_DEPOSIT">Refundable / Deposit Ledger (tax at final invoice)</option>
                <option value="TAX_INVOICE_ON_ADVANCE">Tax Invoice on Advance Receipt</option>
              </SelectNative>
              <p className="text-[11.5px] text-[var(--dx-text-secondary)]">
                Confirm applicability with a Nepalese CA before live billing.
              </p>
            </div>

            <div className="flex items-center gap-2.5 sm:col-span-2 pt-1">
              <input
                id="vatRegistered"
                type="checkbox"
                checked={form.vatRegistered}
                onChange={(e) => setForm((f) => ({ ...f, vatRegistered: e.target.checked }))}
                className="h-4 w-4 rounded border-[var(--dx-border)] accent-[var(--dx-brand)]"
              />
              <Label htmlFor="vatRegistered" className="text-[13px] text-[var(--dx-navy)] cursor-pointer">
                VAT-registered business (13% standard VAT where applicable)
              </Label>
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : 'Save changes'}
          </Button>
        </div>
      </form>

      <Card>
        <CardHeader>
          <CardTitle>Enabled Modules</CardTitle>
          <span className="text-[11.5px] text-[var(--dx-text-secondary)]">
            Managed by DX Creative Studio Platform Admin
          </span>
        </CardHeader>
        <CardContent className="divide-y divide-[var(--dx-border)] p-0">
          {modules.map((m) => (
            <div key={m.moduleKey} className="flex items-center justify-between px-4 py-3 text-[13px]">
              <span className="font-medium text-[var(--dx-navy)]">
                {MODULE_LABELS[m.moduleKey] ?? m.moduleKey}
              </span>
              <Badge tone={m.isEnabled ? 'success' : 'neutral'}>
                {m.isEnabled ? 'Enabled' : 'Disabled'}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="border-[var(--dx-info-border)] bg-[var(--dx-info-soft)]/50">
        <CardContent className="flex items-start gap-3 p-4 text-[12.5px] text-[var(--dx-navy)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--dx-info)]" />
          <div>
            <div className="font-semibold">IRD Compliance Gate Active</div>
            <p className="mt-0.5 text-[var(--dx-text-secondary)]">
              This workspace operates in <strong>DEMO</strong> mode. Live CBMS submission and official tax invoice issuance remain disabled until applicable IRD software listing and verification approvals are complete.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
