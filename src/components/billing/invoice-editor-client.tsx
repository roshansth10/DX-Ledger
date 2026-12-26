'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  AlertCircle,
  Check,
  ShieldAlert,
  UserPlus,
  X,
  Calendar,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  calculateInvoiceTotals,
  decimalQtyToMilli,
  formatNpr,
  nprToPaisa,
  percentToBps,
  type DiscountType,
  type InvoiceType,
  type NumberGrouping,
  type PricingMode,
  type TaxClass,
  type TaxPointMode,
} from '@/lib/money';
import { paisaToNepaliWords } from '@/lib/amount-in-words';
import { formatDualDate } from '@/lib/nepali-date';

export interface EditorCustomerOption {
  id: string;
  name: string;
  panVatNumber: string | null;
  address: string | null;
  phone: string | null;
}

export interface EditorCatalogOption {
  id: string;
  name: string;
  description: string | null;
  unit: string;
  sellingPricePaisa: string;
  taxClass: TaxClass;
}

export interface EditorBranchOption {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface EditorLineState {
  key: string;
  catalogItemId: string | null;
  title: string;
  description: string;
  unit: string;
  quantity: string;
  rate: string;
  lineDiscountType: DiscountType;
  lineDiscountValue: string;
  taxClass: TaxClass;
}

export interface InvoiceEditorProps {
  mode: 'create' | 'edit';
  invoiceId?: string;
  tenantId: string;
  vatRegistered: boolean;
  numberFormat: NumberGrouping;
  venueEnabled: boolean;
  canIssue: boolean;
  customers: EditorCustomerOption[];
  catalog: EditorCatalogOption[];
  branches: EditorBranchOption[];
  initialData: {
    customerId: string;
    branchId: string;
    invoiceType: InvoiceType;
    pricingMode: PricingMode;
    taxPointMode: TaxPointMode;
    invoiceDateAd: string;
    dueDateAd: string;
    paymentTerms: string;
    referenceCode: string;
    notes: string;
    invoiceDiscountType: DiscountType;
    invoiceDiscountValue: string;
    lines: EditorLineState[];
  };
}

export function InvoiceEditorClient({
  mode,
  invoiceId,
  tenantId,
  vatRegistered,
  numberFormat,
  venueEnabled,
  canIssue,
  customers: initialCustomers,
  catalog,
  branches,
  initialData,
}: InvoiceEditorProps) {
  const router = useRouter();
  const [customers, setCustomers] = React.useState(initialCustomers);
  const [form, setForm] = React.useState(initialData);
  const [dirty, setDirty] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [issueModalOpen, setIssueModalOpen] = React.useState(false);
  const [quickCustOpen, setQuickCustOpen] = React.useState(false);
  const [newCust, setNewCust] = React.useState({ name: '', phone: '', panVatNumber: '', address: '' });

  interface UnallocatedCredit {
    id: string;
    receiptNumber: string;
    ledgerType: string;
    method: string;
    paymentDateBs: string;
    paymentDateAd: string;
    amountPaisa: string;
    availablePaisa: string;
    taxAlreadyAccounted: boolean;
  }

  const [credits, setCredits] = React.useState<UnallocatedCredit[]>([]);
  const [creditsLoading, setCreditsLoading] = React.useState(false);
  const [selectedCredits, setSelectedCredits] = React.useState<
    Record<string, { checked: boolean; amount: string }>
  >({});

  React.useEffect(() => {
    let active = true;
    if (!form.customerId) {
      setCredits([]);
      setSelectedCredits({});
      return;
    }
    setCreditsLoading(true);
    fetch(`/api/customers/${form.customerId}/unallocated-credits`)
      .then((r) => (r.ok ? r.json() : { credits: [] }))
      .then((data: { credits?: UnallocatedCredit[] }) => {
        if (!active) return;
        const list = data.credits ?? [];
        setCredits(list);
        setSelectedCredits((prev) => {
          const next: Record<string, { checked: boolean; amount: string }> = {};
          for (const c of list) {
            const availNpr = (BigInt(c.availablePaisa) / 100n).toString();
            const availRem = (BigInt(c.availablePaisa) % 100n).toString().padStart(2, '0');
            const defaultAmt = availRem === '00' ? availNpr : `${availNpr}.${availRem}`;
            next[c.id] = prev[c.id] ?? { checked: false, amount: defaultAmt };
          }
          return next;
        });
      })
      .catch(() => {
        if (active) setCredits([]);
      })
      .finally(() => {
        if (active) setCreditsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [form.customerId]);

  // Local recovery key (strictly non-authoritative unsaved draft recovery)
  const recoveryKey = `dx-ledger-draft-${tenantId}-${invoiceId ?? 'new'}`;

  // Warn on unsaved changes
  React.useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // Autosave unsaved edits to sessionStorage for crash/offline recovery
  React.useEffect(() => {
    if (dirty) {
      try {
        sessionStorage.setItem(recoveryKey, JSON.stringify(form));
      } catch {
        // ignore storage quota errors
      }
    }
  }, [dirty, form, recoveryKey]);

  const updateForm = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setDirty(true);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const addLine = React.useCallback(() => {
    setDirty(true);
    setForm((prev) => ({
      ...prev,
      lines: [
        ...prev.lines,
        {
          key: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          catalogItemId: null,
          title: '',
          description: '',
          unit: 'Unit',
          quantity: '1',
          rate: '0',
          lineDiscountType: 'FIXED',
          lineDiscountValue: '0',
          taxClass: vatRegistered ? 'TAXABLE_13' : 'NON_VAT',
        },
      ],
    }));
  }, [vatRegistered]);

  const removeLine = (key: string) => {
    if (form.lines.length <= 1) return;
    setDirty(true);
    setForm((prev) => ({ ...prev, lines: prev.lines.filter((l) => l.key !== key) }));
  };

  const moveLine = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= form.lines.length) return;
    setDirty(true);
    setForm((prev) => {
      const copy = [...prev.lines];
      const [moved] = copy.splice(idx, 1);
      if (moved) copy.splice(nextIdx, 0, moved);
      return { ...prev, lines: copy };
    });
  };

  const updateLine = (key: string, patch: Partial<EditorLineState>) => {
    setDirty(true);
    setForm((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    }));
  };

  const pickCatalogItem = (key: string, catalogId: string) => {
    const item = catalog.find((c) => c.id === catalogId);
    if (!item) return;
    updateLine(key, {
      catalogItemId: item.id,
      title: item.name,
      description: item.description ?? '',
      unit: item.unit,
      rate: (BigInt(item.sellingPricePaisa) / 100n).toString(),
      taxClass: item.taxClass,
    });
  };

  // Safe client-side preview using the exact same BigInt money engine (server always recalculates!)
  const calcResult = React.useMemo(() => {
    try {
      const invDiscVal =
        form.invoiceDiscountType === 'PERCENT'
          ? percentToBps(form.invoiceDiscountValue || '0')
          : nprToPaisa(form.invoiceDiscountValue || '0');
      return calculateInvoiceTotals({
        pricingMode: form.pricingMode,
        invoiceType: form.invoiceType,
        vatRegistered,
        taxPointMode: form.taxPointMode,
        invoiceDiscountType: form.invoiceDiscountType,
        invoiceDiscountValue: invDiscVal,
        lines: form.lines.map((l) => ({
          quantityMilli: decimalQtyToMilli(l.quantity || '1'),
          ratePaisa: nprToPaisa(l.rate || '0'),
          lineDiscountType: l.lineDiscountType,
          lineDiscountValue:
            l.lineDiscountType === 'PERCENT'
              ? percentToBps(l.lineDiscountValue || '0')
              : nprToPaisa(l.lineDiscountValue || '0'),
          taxClass: l.taxClass,
        })),
      });
    } catch {
      return null;
    }
  }, [form, vatRegistered]);

  const dualDate = React.useMemo(() => {
    try {
      return formatDualDate(form.invoiceDateAd);
    } catch {
      return null;
    }
  }, [form.invoiceDateAd]);

  const selectedCustomer = customers.find((c) => c.id === form.customerId) ?? null;
  const fmt = (p: bigint) => formatNpr(p, { grouping: numberFormat });

  const allocatedAdvancesPaisa = React.useMemo(() => {
    let total = 0n;
    for (const c of credits) {
      const sel = selectedCredits[c.id];
      if (!sel?.checked) continue;
      try {
        const amt = nprToPaisa(sel.amount || '0');
        const avail = BigInt(c.availablePaisa);
        if (amt > 0n) {
          total += amt > avail ? avail : amt;
        }
      } catch {
        // ignore invalid intermediate input
      }
    }
    return total;
  }, [credits, selectedCredits]);

  const effectiveBalanceDuePaisa = React.useMemo(() => {
    if (!calcResult) return null;
    const due = calcResult.grandTotalPaisa - allocatedAdvancesPaisa;
    return due > 0n ? due : 0n;
  }, [calcResult, allocatedAdvancesPaisa]);

  const overAllocatedAdvance = Boolean(
    calcResult && allocatedAdvancesPaisa > calcResult.grandTotalPaisa,
  );

  const saveDraft = React.useCallback(async (): Promise<string | null> => {
    setError(null);
    setSuccess(null);
    if (!form.customerId) {
      setError('Please select a customer before saving.');
      return null;
    }
    if (form.lines.some((l) => !l.title.trim())) {
      setError('Every line item requires a title.');
      return null;
    }
    setBusy(true);
    try {
      const payload = {
        customerId: form.customerId,
        branchId: form.branchId,
        invoiceType: form.invoiceType,
        pricingMode: form.pricingMode,
        taxPointMode: form.taxPointMode,
        invoiceDateAd: form.invoiceDateAd,
        dueDateAd: form.dueDateAd || null,
        paymentTerms: form.paymentTerms || null,
        referenceCode: form.referenceCode || null,
        notes: form.notes || null,
        invoiceDiscountType: form.invoiceDiscountType,
        invoiceDiscountValue: form.invoiceDiscountValue || '0',
        lines: form.lines.map((l) => ({
          catalogItemId: l.catalogItemId,
          title: l.title,
          description: l.description || null,
          unit: l.unit,
          quantity: l.quantity,
          rate: l.rate,
          lineDiscountType: l.lineDiscountType,
          lineDiscountValue: l.lineDiscountValue || '0',
          taxClass: l.taxClass,
        })),
      };

      const url = mode === 'edit' && invoiceId ? `/api/invoices/${invoiceId}` : '/api/invoices';
      const method = mode === 'edit' && invoiceId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !json.id) {
        setError(json.error ?? 'Failed to save draft invoice.');
        return null;
      }
      setDirty(false);
      try {
        sessionStorage.removeItem(recoveryKey);
      } catch {
        // ignore
      }
      setSuccess('Draft saved.');
      if (mode === 'create') {
        router.replace(`/invoices/${json.id}/edit`);
      }
      return json.id;
    } finally {
      setBusy(false);
    }
  }, [form, invoiceId, mode, recoveryKey, router]);

  async function handleConfirmIssue() {
    const savedId = await saveDraft();
    if (!savedId) {
      setIssueModalOpen(false);
      return;
    }
    setBusy(true);
    try {
      const allocateAdvances = credits
        .filter((c) => selectedCredits[c.id]?.checked)
        .map((c) => {
          const raw = selectedCredits[c.id]!.amount || '0';
          return { paymentId: c.id, amount: raw };
        })
        .filter((a) => {
          try {
            return nprToPaisa(a.amount) > 0n;
          } catch {
            return false;
          }
        });

      const idemKey = `issue-${savedId}-${crypto.randomUUID()}`;
      const res = await fetch(`/api/invoices/${savedId}/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          idempotencyKey: idemKey,
          allocateAdvances: allocateAdvances.length > 0 ? allocateAdvances : undefined,
        }),
      });
      const json = (await res.json()) as { invoiceNumber?: string; error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Could not issue invoice.');
        setIssueModalOpen(false);
        return;
      }
      setIssueModalOpen(false);
      router.push(`/invoices/${savedId}`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickCustomer(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...newCust, customerType: newCust.panVatNumber ? 'BUSINESS' : 'INDIVIDUAL' }),
    });
    if (res.ok) {
      const json = (await res.json()) as { customer: EditorCustomerOption };
      setCustomers((prev) => [...prev, json.customer]);
      updateForm('customerId', json.customer.id);
      setQuickCustOpen(false);
      setNewCust({ name: '', phone: '', panVatNumber: '', address: '' });
    }
  }

  // Non-conflicting keyboard shortcuts (Alt+N add row, Alt+S save draft, Alt+I review & issue)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const k = e.key.toLowerCase();
      if (k === 'n') {
        e.preventDefault();
        addLine();
      } else if (k === 's') {
        e.preventDefault();
        void saveDraft();
      } else if (k === 'i' && canIssue) {
        e.preventDefault();
        setIssueModalOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [addLine, canIssue, saveDraft]);

  return (
    <div className="mx-auto max-w-[1380px] space-y-5">
      {/* Page header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            {mode === 'edit' ? 'Edit invoice' : 'New invoice'}
          </h1>
          <Badge tone="neutral">Draft</Badge>
          {dirty && <span className="text-[11.5px] text-[var(--dx-warn)]">Unsaved changes</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outlineBrand" onClick={() => void saveDraft()} disabled={busy}>
            Save draft
          </Button>
          {canIssue && (
            <Button onClick={() => setIssueModalOpen(true)} disabled={busy}>
              Review &amp; issue
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3.5 py-2 text-[13px] text-[var(--dx-danger)]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 rounded-[6px] border border-[#bfe3d0] bg-[var(--dx-brand-soft)] px-3.5 py-2 text-[13px] text-[var(--dx-brand)]">
          <Check className="h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* 2-Column Signature Layout (matching design-references/new-invoice.jpg) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_360px]">
        {/* Left Main Editor */}
        <div className="space-y-4 min-w-0">
          {/* Metadata Card */}
          <Card>
            <CardContent className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="invCustomer">Customer *</Label>
                  <button
                    type="button"
                    onClick={() => setQuickCustOpen(true)}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--dx-brand)] hover:underline cursor-pointer"
                  >
                    <UserPlus className="h-3 w-3" /> Quick add
                  </button>
                </div>
                <SelectNative
                  id="invCustomer"
                  value={form.customerId}
                  onChange={(e) => updateForm('customerId', e.target.value)}
                >
                  <option value="">Select customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectNative>
                {selectedCustomer && (
                  <p className="text-[11.5px] text-[var(--dx-text-secondary)]">
                    {[
                      selectedCustomer.panVatNumber ? `PAN: ${selectedCustomer.panVatNumber}` : null,
                      selectedCustomer.address,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'No address recorded'}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="invDate">Invoice date *</Label>
                <div className="relative flex items-center gap-2">
                  <Input
                    id="invDate"
                    type="date"
                    value={form.invoiceDateAd}
                    onChange={(e) => updateForm('invoiceDateAd', e.target.value)}
                    className="w-40 shrink-0"
                  />
                  {dualDate && (
                    <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface-muted)] px-2.5 h-9 text-[12.5px] font-medium text-[var(--dx-navy)] truncate">
                      <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--dx-text-secondary)]" />
                      {dualDate.bs}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="invRef">{venueEnabled ? 'Booking / Reference (optional)' : 'Reference (optional)'}</Label>
                <Input
                  id="invRef"
                  value={form.referenceCode}
                  onChange={(e) => updateForm('referenceCode', e.target.value)}
                  placeholder={venueEnabled ? 'BK-2083-024' : 'PO-2083-01'}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="invType">Invoice type *</Label>
                <div className="grid grid-cols-2 gap-2">
                  <SelectNative
                    id="invType"
                    value={form.invoiceType}
                    onChange={(e) => {
                      const next = e.target.value as InvoiceType;
                      updateForm('invoiceType', next);
                      if (next === 'PAN_BILL') updateForm('taxPointMode', 'PAN_NON_VAT');
                      else updateForm('taxPointMode', vatRegistered ? 'FULL_AT_INVOICE' : 'PAN_NON_VAT');
                    }}
                  >
                    <option value="TAX_INVOICE">VAT (13%)</option>
                    <option value="PAN_BILL">PAN only</option>
                    <option value="ABBREVIATED">Abbreviated</option>
                  </SelectNative>
                  <SelectNative
                    value={form.pricingMode}
                    onChange={(e) => updateForm('pricingMode', e.target.value as PricingMode)}
                    aria-label="Pricing mode"
                  >
                    <option value="TAX_EXCLUSIVE">Tax exclusive</option>
                    <option value="TAX_INCLUSIVE">Tax inclusive</option>
                  </SelectNative>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="invBranch">Branch</Label>
                <SelectNative
                  id="invBranch"
                  value={form.branchId}
                  onChange={(e) => updateForm('branchId', e.target.value)}
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </SelectNative>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="invDue">Due date</Label>
                <Input
                  id="invDue"
                  type="date"
                  value={form.dueDateAd}
                  onChange={(e) => updateForm('dueDateAd', e.target.value)}
                />
              </div>
            </CardContent>
          </Card>

          {/* Line Items Card */}
          <Card>
            <div className="hidden sm:grid grid-cols-[28px_1fr_76px_126px_94px_112px_28px] items-center gap-2 border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] px-3 py-2 text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
              <span />
              <span>Item</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Rate (NPR)</span>
              <span>Tax</span>
              <span className="text-right">Amount (NPR)</span>
              <span className="sr-only">Actions</span>
            </div>

            <div className="divide-y divide-[var(--dx-border)]">
              {form.lines.map((line, idx) => {
                const lineCalc = calcResult?.lines[idx];
                return (
                  <div
                    key={line.key}
                    className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-[28px_1fr_76px_126px_94px_112px_28px] sm:items-start sm:gap-2"
                  >
                    {/* Accessible reorder arrows */}
                    <div className="hidden sm:flex flex-col items-center pt-1 text-[var(--dx-text-muted)]">
                      <button
                        type="button"
                        onClick={() => moveLine(idx, -1)}
                        disabled={idx === 0}
                        className="hover:text-[var(--dx-navy)] disabled:opacity-30 cursor-pointer"
                        aria-label="Move item up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveLine(idx, 1)}
                        disabled={idx === form.lines.length - 1}
                        className="hover:text-[var(--dx-navy)] disabled:opacity-30 cursor-pointer"
                        aria-label="Move item down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1.5 min-w-0">
                      <SelectNative
                        value={line.catalogItemId ?? ''}
                        onChange={(e) => pickCatalogItem(line.key, e.target.value)}
                        className="h-7 text-[11.5px] text-[var(--dx-text-secondary)]"
                        aria-label="Pick from catalogue"
                      >
                        <option value="">Pick from catalogue (optional)...</option>
                        {catalog.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} — {c.unit}
                          </option>
                        ))}
                      </SelectNative>
                      <Input
                        value={line.title}
                        onChange={(e) => updateLine(line.key, { title: e.target.value })}
                        placeholder="Item or service title"
                        className="h-8 font-medium"
                      />
                      <Input
                        value={line.description}
                        onChange={(e) => updateLine(line.key, { description: e.target.value })}
                        placeholder="Description (optional)"
                        className="h-7 text-[12px] text-[var(--dx-text-secondary)]"
                      />
                    </div>

                    <div className="space-y-1">
                      <Input
                        value={line.quantity}
                        onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                        inputMode="decimal"
                        className="h-8 text-right tabular-nums"
                        aria-label="Quantity"
                      />
                      <Input
                        value={line.unit}
                        onChange={(e) => updateLine(line.key, { unit: e.target.value })}
                        className="h-6 text-[11px] text-center text-[var(--dx-text-secondary)] px-1"
                        aria-label="Unit"
                      />
                    </div>

                    <div className="space-y-1">
                      <Input
                        value={line.rate}
                        onChange={(e) => updateLine(line.key, { rate: e.target.value })}
                        inputMode="decimal"
                        className="h-8 text-right tabular-nums"
                        aria-label="Rate"
                      />
                      <div className="flex items-center gap-1">
                        <SelectNative
                          value={line.lineDiscountType}
                          onChange={(e) =>
                            updateLine(line.key, {
                              lineDiscountType: e.target.value as DiscountType,
                            })
                          }
                          className="h-6 w-[60px] shrink-0 pl-1.5 pr-4 text-[10.5px]"
                          aria-label="Line discount type"
                        >
                          <option value="FIXED">Rs</option>
                          <option value="PERCENT">%</option>
                        </SelectNative>
                        <Input
                          value={line.lineDiscountValue}
                          onChange={(e) =>
                            updateLine(line.key, { lineDiscountValue: e.target.value })
                          }
                          inputMode="decimal"
                          placeholder="Disc"
                          className="h-6 text-right text-[11px] tabular-nums px-1.5"
                          aria-label="Line discount"
                        />
                      </div>
                    </div>

                    <SelectNative
                      value={line.taxClass}
                      onChange={(e) => updateLine(line.key, { taxClass: e.target.value as TaxClass })}
                      className="h-8 text-[11.5px]"
                      disabled={!vatRegistered || form.invoiceType === 'PAN_BILL'}
                      aria-label="Tax class"
                    >
                      <option value="TAXABLE_13">13% VAT</option>
                      <option value="EXEMPT">Exempt</option>
                      <option value="NON_VAT">Non-VAT</option>
                    </SelectNative>

                    <div className="text-right tabular-nums pt-1.5 text-[13px] font-semibold text-[var(--dx-navy)]">
                      {lineCalc ? fmt(lineCalc.lineSubtotalPaisa - lineCalc.lineDiscountPaisa) : '—'}
                    </div>

                    <button
                      type="button"
                      onClick={() => removeLine(line.key)}
                      disabled={form.lines.length <= 1}
                      className="flex justify-center pt-1.5 text-[var(--dx-text-muted)] hover:text-[var(--dx-danger)] disabled:opacity-30 cursor-pointer"
                      aria-label="Remove item"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-[var(--dx-border)] px-4 py-2.5 flex items-center justify-between">
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--dx-brand)] hover:underline cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Add item
              </button>
              <span className="hidden sm:inline text-[11px] text-[var(--dx-text-muted)]">
                Shortcuts: Alt+N add row · Alt+S save draft{canIssue ? ' · Alt+I issue' : ''}
              </span>
            </div>
          </Card>

          {/* Terms & Notes Card */}
          <Card>
            <CardContent className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="invTerms">Payment terms</Label>
                <SelectNative
                  id="invTerms"
                  value={form.paymentTerms}
                  onChange={(e) => updateForm('paymentTerms', e.target.value)}
                >
                  <option value="Due within 15 days">Due within 15 days</option>
                  <option value="Due on receipt">Due on receipt</option>
                  <option value="Due within 7 days">Due within 7 days</option>
                  <option value="Due within 30 days">Due within 30 days</option>
                </SelectNative>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="invNotes">Notes (optional)</Label>
                <textarea
                  id="invNotes"
                  rows={2}
                  value={form.notes}
                  onChange={(e) => updateForm('notes', e.target.value)}
                  placeholder="Balance to be settled within 15 days from the invoice date."
                  className="w-full rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 py-2 text-[13px] text-[var(--dx-navy)] focus:outline-none focus:border-[var(--dx-brand)]"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Sticky Summary Column */}
        <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <Card>
            <CardHeader>
              <CardTitle>Invoice summary</CardTitle>
              <span className="text-[11.5px] font-medium text-[var(--dx-text-secondary)]">NPR</span>
            </CardHeader>
            <CardContent className="space-y-3 p-4 text-[13px]">
              <SumRow label="Subtotal" value={calcResult ? fmt(calcResult.subtotalPaisa) : '—'} />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--dx-text-secondary)]">Discount</span>
                <div className="flex items-center gap-1.5">
                  <SelectNative
                    value={form.invoiceDiscountType}
                    onChange={(e) =>
                      updateForm('invoiceDiscountType', e.target.value as DiscountType)
                    }
                    className="h-7 w-12 px-1 text-[11px]"
                    aria-label="Invoice discount type"
                  >
                    <option value="FIXED">Rs</option>
                    <option value="PERCENT">%</option>
                  </SelectNative>
                  <Input
                    value={form.invoiceDiscountValue}
                    onChange={(e) => updateForm('invoiceDiscountValue', e.target.value)}
                    inputMode="decimal"
                    className="h-7 w-24 text-right tabular-nums text-[12.5px]"
                    aria-label="Invoice discount value"
                  />
                </div>
              </div>

              {calcResult && calcResult.discountPaisa > 0n && (
                <SumRow label="Total discounts" value={`-${fmt(calcResult.discountPaisa)}`} muted />
              )}

              <div className="border-t border-[var(--dx-border)] pt-2.5 space-y-2">
                <SumRow label="Taxable amount" value={calcResult ? fmt(calcResult.taxablePaisa) : '—'} />
                {calcResult && calcResult.exemptPaisa > 0n && (
                  <SumRow label="Exempt / Non-VAT" value={fmt(calcResult.exemptPaisa)} />
                )}
                <SumRow label="VAT (13%)" value={calcResult ? fmt(calcResult.vatPaisa) : '—'} />
              </div>

              <div className="border-t border-[var(--dx-border)] pt-2.5 space-y-2">
                <div className="flex items-center justify-between text-[15px] font-bold text-[var(--dx-navy)] tabular-nums">
                  <span>Total</span>
                  <span>{calcResult ? fmt(calcResult.grandTotalPaisa) : '—'}</span>
                </div>
                {allocatedAdvancesPaisa > 0n && (
                  <SumRow
                    label="Advance received"
                    value={`-${fmt(allocatedAdvancesPaisa)}`}
                  />
                )}
              </div>

              <div className="flex items-center justify-between rounded-[6px] bg-[var(--dx-brand-soft)] px-3 py-2.5 text-[15px] font-bold text-[var(--dx-brand)] tabular-nums">
                <span>Balance due</span>
                <span>{effectiveBalanceDuePaisa !== null ? fmt(effectiveBalanceDuePaisa) : '—'}</span>
              </div>

              {overAllocatedAdvance && (
                <p className="text-[11.5px] font-medium text-[var(--dx-danger)]">
                  Selected advances exceed the invoice total. Adjust the allocated amount before issuing.
                </p>
              )}

              {calcResult && (
                <p className="text-[11.5px] text-[var(--dx-text-secondary)] leading-relaxed pt-1">
                  {paisaToNepaliWords(calcResult.grandTotalPaisa)}
                </p>
              )}
              <p className="text-[10.5px] text-[var(--dx-text-muted)]">
                Authoritative totals are recalculated on the server before saving or issuing.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Linked payments</CardTitle>
              <Link href="/payments" className="text-[12px] font-medium text-[var(--dx-brand)] hover:underline">
                + Add payment
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {creditsLoading ? (
                <div className="p-4 text-[12.5px] text-[var(--dx-text-secondary)]">
                  Checking unallocated customer advances...
                </div>
              ) : credits.length === 0 ? (
                <div className="p-4 text-[12.5px] text-[var(--dx-text-secondary)]">
                  No unallocated advances for this customer. Record advances or post-issuance receipts under{' '}
                  <Link href="/payments" className="text-[var(--dx-brand)] hover:underline">
                    Payments &amp; Receipts
                  </Link>
                  .
                </div>
              ) : (
                <div className="divide-y divide-[var(--dx-border)] text-[12px]">
                  <div className="grid grid-cols-[20px_1fr_auto] items-center gap-2 bg-[var(--dx-surface-muted)] px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                    <span />
                    <span>Reference &amp; Date</span>
                    <span className="text-right">Apply (NPR)</span>
                  </div>
                  {credits.map((c) => {
                    const sel = selectedCredits[c.id] ?? { checked: false, amount: '0' };
                    return (
                      <div key={c.id} className="grid grid-cols-[20px_1fr_104px] items-start gap-2 px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={sel.checked}
                          onChange={(e) =>
                            setSelectedCredits((prev) => ({
                              ...prev,
                              [c.id]: { ...sel, checked: e.target.checked },
                            }))
                          }
                          className="mt-1 h-3.5 w-3.5 accent-[var(--dx-brand)] cursor-pointer"
                          aria-label={`Apply ${c.receiptNumber}`}
                        />
                        <div className="min-w-0">
                          <div className="font-mono font-medium text-[var(--dx-navy)] truncate">
                            {c.receiptNumber}
                          </div>
                          <div className="text-[11px] text-[var(--dx-text-secondary)]">
                            {c.method.replace('_', ' ')} · {c.paymentDateBs}
                          </div>
                          <div className="text-[10.5px] text-[var(--dx-text-muted)] tabular-nums">
                            Avail: {fmt(BigInt(c.availablePaisa))}
                            {c.taxAlreadyAccounted ? ' · Tax accounted' : ''}
                          </div>
                        </div>
                        <Input
                          value={sel.amount}
                          disabled={!sel.checked}
                          onChange={(e) =>
                            setSelectedCredits((prev) => ({
                              ...prev,
                              [c.id]: { ...sel, amount: e.target.value },
                            }))
                          }
                          inputMode="decimal"
                          className="h-7 text-right text-[12px] tabular-nums px-1.5"
                          aria-label={`Allocation amount for ${c.receiptNumber}`}
                        />
                      </div>
                    );
                  })}
                  <div className="flex items-center justify-between bg-[var(--dx-surface-muted)] px-3 py-2 font-semibold text-[var(--dx-navy)] tabular-nums">
                    <span>Total applied</span>
                    <span>{fmt(allocatedAdvancesPaisa)}</span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Immutability Confirmation Modal */}
      {issueModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[var(--dx-warn)]" />
                <span>Review &amp; Issue (DEMO)</span>
              </CardTitle>
              <button
                type="button"
                onClick={() => setIssueModalOpen(false)}
                className="rounded-[6px] p-1 text-[var(--dx-text-secondary)] hover:bg-[var(--dx-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="space-y-3 text-[13px] text-[var(--dx-text-secondary)]">
              <p>
                Issuing this invoice will allocate the next unique{' '}
                <strong className="text-[var(--dx-navy)]">DEMO</strong> sequence number and make all financial fields and line items <strong className="text-[var(--dx-navy)]">permanently immutable</strong>.
              </p>
              <p>
                Any future correction requires issuing an authorized credit note or debit note.
              </p>
              <div className="rounded-[6px] border border-[var(--dx-info-border)] bg-[var(--dx-info-soft)] px-3 py-2 text-[12px] text-[var(--dx-info)] space-y-1">
                <div>
                  Total: <strong>NPR {calcResult ? fmt(calcResult.grandTotalPaisa) : '—'}</strong> · Compliance Mode: <strong>DEMO (not valid for tax)</strong>
                </div>
                {allocatedAdvancesPaisa > 0n && (
                  <div>
                    Applying advances: <strong>NPR {fmt(allocatedAdvancesPaisa)}</strong> · Resulting balance due:{' '}
                    <strong>NPR {effectiveBalanceDuePaisa !== null ? fmt(effectiveBalanceDuePaisa) : '—'}</strong>
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setIssueModalOpen(false)}>
                  Cancel
                </Button>
                <Button onClick={handleConfirmIssue} disabled={busy || overAllocatedAdvance}>
                  {busy ? 'Issuing...' : 'Confirm & issue'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Quick Customer Create Modal */}
      {quickCustOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle>Quick Add Customer</CardTitle>
              <button
                type="button"
                onClick={() => setQuickCustOpen(false)}
                className="rounded-[6px] p-1 text-[var(--dx-text-secondary)] hover:bg-[var(--dx-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleQuickCustomer} className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="qcName">Name *</Label>
                  <Input
                    id="qcName"
                    required
                    value={newCust.name}
                    onChange={(e) => setNewCust((c) => ({ ...c, name: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="qcPhone">Phone</Label>
                  <Input
                    id="qcPhone"
                    value={newCust.phone}
                    onChange={(e) => setNewCust((c) => ({ ...c, phone: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="qcPan">PAN / VAT</Label>
                  <Input
                    id="qcPan"
                    value={newCust.panVatNumber}
                    onChange={(e) => setNewCust((c) => ({ ...c, panVatNumber: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="qcAddr">Address</Label>
                  <Input
                    id="qcAddr"
                    value={newCust.address}
                    onChange={(e) => setNewCust((c) => ({ ...c, address: e.target.value }))}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setQuickCustOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit">Add customer</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function SumRow({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={`flex items-center justify-between tabular-nums ${muted ? 'text-[12px] text-[var(--dx-text-secondary)]' : ''}`}>
      <span className="text-[var(--dx-text-secondary)]">{label}</span>
      <span className={muted ? '' : 'font-medium text-[var(--dx-navy)]'}>{value}</span>
    </div>
  );
}
