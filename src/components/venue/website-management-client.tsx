'use client';

import * as React from 'react';
import { ExternalLink, Eye, Globe, ImagePlus, Trash2, CheckCircle2, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr } from '@/lib/money';
import {
  GALLERY_CATEGORIES,
  GALLERY_CATEGORY_LABELS,
  type GalleryCategoryKey,
  type WebsiteConfig,
} from '@/modules/venue/website-config';

interface AdminPayload {
  tenantSlug: string;
  publicWebsiteModuleEnabled: boolean;
  website: {
    id: string;
    status: 'DRAFT' | 'PUBLISHED';
    customDomain: string | null;
    publishedAt: string | null;
    noindex: boolean;
    draftConfig: WebsiteConfig;
    hasUnpublishedChanges: boolean;
    updatedAt: string;
  } | null;
  halls: Array<{
    id: string;
    name: string;
    code: string;
    isActive: boolean;
    archivedAt: string | null;
    isPublic: boolean;
    publicSlug: string | null;
    publicSummary: string | null;
    publicHighlights: string[];
    showBaseRentPublic: boolean;
    maxCapacity: number;
  }>;
  packages: Array<{
    id: string;
    name: string;
    tier: string;
    isActive: boolean;
    isPublic: boolean;
    publicSortOrder: number;
    publicConditions: string | null;
  }>;
  addons: Array<{
    id: string;
    name: string;
    isPublicAddon: boolean;
    publicDescription: string | null;
    pricingMethod: string;
    sellingPricePaisa: string;
    isActive: boolean;
  }>;
  gallery: Array<{
    id: string;
    category: GalleryCategoryKey;
    title: string;
    caption: string | null;
    altText: string;
    imageUrl: string;
    sortOrder: number;
    isPublished: boolean;
    isFeatured: boolean;
  }>;
}

type TabKey = 'overview' | 'brand' | 'visibility' | 'gallery' | 'contact';

export function WebsiteManagementClient({ initial }: { initial: AdminPayload }) {
  const [tab, setTab] = React.useState<TabKey>('overview');
  const [data, setData] = React.useState<AdminPayload>(initial);
  const [draft, setDraft] = React.useState<WebsiteConfig | null>(initial.website?.draftConfig ?? null);
  const [noindex, setNoindex] = React.useState<boolean>(initial.website?.noindex ?? true);
  const [halls, setHalls] = React.useState(initial.halls);
  const [packages, setPackages] = React.useState(initial.packages);
  const [addons, setAddons] = React.useState(initial.addons);
  const [gallery, setGallery] = React.useState(initial.gallery);

  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newGal, setNewGal] = React.useState({
    category: 'WEDDINGS' as GalleryCategoryKey,
    title: '',
    altText: '',
    caption: '',
    imageUrl: '',
    isFeatured: false,
  });

  async function refresh() {
    const res = await fetch('/api/venue/website');
    if (res.ok) {
      const json = (await res.json()) as AdminPayload;
      setData(json);
      if (json.website) {
        setDraft(json.website.draftConfig);
        setNoindex(json.website.noindex);
      }
      setHalls(json.halls);
      setPackages(json.packages);
      setAddons(json.addons);
      setGallery(json.gallery);
    }
  }

  async function saveDraft() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/venue/website', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftConfig: draft ?? undefined,
          noindex,
          hallVisibility: halls.map((h) => ({
            id: h.id,
            isPublic: h.isPublic,
            publicSlug: h.publicSlug,
            publicSummary: h.publicSummary,
            publicHighlights: h.publicHighlights,
            showBaseRentPublic: h.showBaseRentPublic,
          })),
          packageVisibility: packages.map((p) => ({
            id: p.id,
            isPublic: p.isPublic,
            publicSortOrder: p.publicSortOrder,
            publicConditions: p.publicConditions,
          })),
          addonVisibility: addons.map((a) => ({
            id: a.id,
            isPublicAddon: a.isPublicAddon,
            publicDescription: a.publicDescription,
          })),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setNotice({ type: 'err', text: json.error ?? 'Failed to save draft.' });
        return;
      }
      setNotice({ type: 'ok', text: 'Draft changes saved. Publish when ready to make them live.' });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function togglePublish(action: 'PUBLISH' | 'UNPUBLISH') {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/venue/website/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        setNotice({ type: 'err', text: `Failed to ${action.toLowerCase()} website.` });
        return;
      }
      setNotice({
        type: 'ok',
        text: action === 'PUBLISH' ? 'Website published successfully.' : 'Website set to Draft (offline).',
      });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/venue/website/media', { method: 'POST', body: fd });
      const json = (await res.json()) as { asset?: { publicUrl: string }; error?: string };
      if (!res.ok || !json.asset) {
        setNotice({ type: 'err', text: json.error ?? 'Upload rejected.' });
        return;
      }
      setNewGal((g) => ({ ...g, imageUrl: json.asset!.publicUrl }));
      setNotice({ type: 'ok', text: 'Image validated, sanitized, and uploaded. Fill details to add it to the gallery.' });
    } finally {
      setBusy(false);
    }
  }

  async function addGalleryItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newGal.imageUrl.trim()) {
      setNotice({ type: 'err', text: 'Upload an image or provide an HTTPS/relative image path first.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/venue/website/gallery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newGal),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setNotice({ type: 'err', text: json.error ?? 'Failed to add gallery item.' });
        return;
      }
      setNewGal({ category: 'WEDDINGS', title: '', altText: '', caption: '', imageUrl: '', isFeatured: false });
      setNotice({ type: 'ok', text: 'Gallery item added.' });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function toggleGalleryPublish(id: string, isPublished: boolean) {
    await fetch('/api/venue/website/gallery', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, isPublished: !isPublished }),
    });
    await refresh();
  }

  async function removeGalleryItem(id: string) {
    await fetch(`/api/venue/website/gallery?id=${id}`, { method: 'DELETE' });
    await refresh();
  }

  const liveUrl = `/v/${data.tenantSlug}`;
  const previewUrl = `/v/${data.tenantSlug}?preview=1`;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Website Management
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Manage draft and published content, visibility flags, gallery media, and SEO for your public venue site.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 text-[12.5px] font-medium text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]"
          >
            <Eye className="h-3.5 w-3.5" /> Preview Draft
          </a>
          <a
            href={liveUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 text-[12.5px] font-medium text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Live Site
          </a>
          <Button onClick={saveDraft} disabled={busy}>
            Save Draft
          </Button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-[6px] border px-3.5 py-2.5 text-[13px] ${
            notice.type === 'ok'
              ? 'border-[var(--dx-brand)]/30 bg-[var(--dx-brand-soft)] text-[var(--dx-brand)]'
              : 'border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] text-[var(--dx-danger)]'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-[var(--dx-border)]">
        {(
          [
            ['overview', 'Overview & Publish'],
            ['brand', 'Brand & Content'],
            ['visibility', 'Visibility'],
            ['gallery', `Gallery & Media (${gallery.length})`],
            ['contact', 'Contact, SEO & Legal'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-2.5 text-[13px] font-medium border-b-2 transition-colors cursor-pointer ${
              tab === k
                ? 'border-[var(--dx-brand)] text-[var(--dx-brand)]'
                : 'border-transparent text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Overview & Publication */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-[var(--dx-brand)]" /> Publication Status
              </CardTitle>
              <Badge tone={data.website?.status === 'PUBLISHED' ? 'success' : 'warning'}>
                {data.website?.status ?? 'DRAFT'}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-4 text-[13px]">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-[6px] border border-[var(--dx-border)] p-3">
                  <div className="text-[11px] uppercase text-[var(--dx-text-muted)]">Public URL</div>
                  <div className="mt-1 font-mono text-[12.5px] text-[var(--dx-navy)]">{liveUrl}</div>
                </div>
                <div className="rounded-[6px] border border-[var(--dx-border)] p-3">
                  <div className="text-[11px] uppercase text-[var(--dx-text-muted)]">Website Module Flag</div>
                  <div className="mt-1 font-medium text-[var(--dx-navy)]">
                    {data.publicWebsiteModuleEnabled ? 'Enabled by Platform Admin' : 'Disabled'}
                  </div>
                </div>
              </div>

              {data.website?.hasUnpublishedChanges && (
                <p className="rounded-[6px] border border-[var(--dx-warn-border)] bg-[var(--dx-warn-soft)] px-3 py-2 text-[12.5px] text-[var(--dx-warn)]">
                  You have saved draft edits that are not yet published to the live website.
                </p>
              )}

              <label className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={noindex}
                  onChange={(e) => setNoindex(e.target.checked)}
                  className="h-4 w-4 accent-[var(--dx-brand)]"
                />
                <span>
                  Prevent search engine indexing (<code>noindex</code>) — recommended before official launch
                </span>
              </label>

              <div className="flex flex-wrap gap-2 pt-2">
                <Button onClick={() => togglePublish('PUBLISH')} disabled={busy || !data.publicWebsiteModuleEnabled}>
                  Publish Live Website
                </Button>
                {data.website?.status === 'PUBLISHED' && (
                  <Button variant="outline" onClick={() => togglePublish('UNPUBLISH')} disabled={busy}>
                    Unpublish (Set Draft)
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Quick Summary</CardTitle></CardHeader>
            <CardContent className="space-y-2.5 text-[13px]">
              <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Public halls</span><span className="tabular-nums font-medium">{halls.filter((h) => h.isPublic && !h.archivedAt).length} / {halls.length}</span></div>
              <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Public packages</span><span className="tabular-nums font-medium">{packages.filter((p) => p.isPublic).length} / {packages.length}</span></div>
              <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Public add-ons</span><span className="tabular-nums font-medium">{addons.filter((a) => a.isPublicAddon).length} / {addons.length}</span></div>
              <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Published gallery</span><span className="tabular-nums font-medium">{gallery.filter((g) => g.isPublished).length}</span></div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tab 2: Brand & Content */}
      {tab === 'brand' && draft && (
        <Card>
          <CardHeader><CardTitle>Brand, Theme &amp; Editorial Copy</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <Label>Venue Brand Name</Label>
                <Input value={draft.brandName} onChange={(e) => setDraft({ ...draft, brandName: e.target.value })} />
              </div>
              <div>
                <Label>Tagline</Label>
                <Input value={draft.tagline} onChange={(e) => setDraft({ ...draft, tagline: e.target.value })} />
              </div>
              <div>
                <Label>Hero Headline</Label>
                <Input value={draft.hero.headline} onChange={(e) => setDraft({ ...draft, hero: { ...draft.hero, headline: e.target.value } })} />
              </div>
              <div>
                <Label>Hero Image URL (relative or HTTPS)</Label>
                <Input value={draft.hero.imageUrl} onChange={(e) => setDraft({ ...draft, hero: { ...draft.hero, imageUrl: e.target.value } })} />
              </div>
              <div className="md:col-span-2">
                <Label>Hero Subheadline</Label>
                <Input value={draft.hero.subheadline} onChange={(e) => setDraft({ ...draft, hero: { ...draft.hero, subheadline: e.target.value } })} />
              </div>
              <div className="md:col-span-2">
                <Label>Venue Intro Body</Label>
                <textarea
                  rows={3}
                  value={draft.intro.body}
                  onChange={(e) => setDraft({ ...draft, intro: { ...draft.intro, body: e.target.value } })}
                  className="w-full rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] p-2.5 text-[13px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-[var(--dx-border)] pt-4 sm:grid-cols-5">
              {(['ivory', 'forest', 'gold', 'charcoal', 'sand'] as const).map((key) => (
                <div key={key}>
                  <Label className="capitalize">{key}</Label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={draft.theme[key]}
                      onChange={(e) => setDraft({ ...draft, theme: { ...draft.theme, [key]: e.target.value } })}
                      className="h-8 w-10 cursor-pointer rounded border border-[var(--dx-border)]"
                    />
                    <span className="font-mono text-[11.5px] text-[var(--dx-text-secondary)]">{draft.theme[key]}</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tab 3: Visibility */}
      {tab === 'visibility' && (
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Halls Visibility</CardTitle></CardHeader>
            <CardContent className="space-y-2.5">
              {halls.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--dx-border)] p-3 text-[13px]">
                  <div>
                    <div className="font-medium text-[var(--dx-navy)]">{h.name} ({h.maxCapacity} max)</div>
                    <div className="font-mono text-[11.5px] text-[var(--dx-text-muted)]">slug: {h.publicSlug ?? 'auto'}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={h.isPublic}
                        onChange={(e) => setHalls((arr) => arr.map((x) => x.id === h.id ? { ...x, isPublic: e.target.checked } : x))}
                        className="accent-[var(--dx-brand)]"
                      />
                      <span>Public</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={h.showBaseRentPublic}
                        onChange={(e) => setHalls((arr) => arr.map((x) => x.id === h.id ? { ...x, showBaseRentPublic: e.target.checked } : x))}
                        className="accent-[var(--dx-brand)]"
                      />
                      <span>Show base rent</span>
                    </label>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Packages Visibility</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {packages.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-[6px] border border-[var(--dx-border)] p-3 text-[13px]">
                  <span className="font-medium text-[var(--dx-navy)]">{p.name} ({p.tier})</span>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={p.isPublic}
                      onChange={(e) => setPackages((arr) => arr.map((x) => x.id === p.id ? { ...x, isPublic: e.target.checked } : x))}
                      className="accent-[var(--dx-brand)]"
                    />
                    <span>Public</span>
                  </label>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Add-ons Visibility</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {addons.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-[6px] border border-[var(--dx-border)] p-3 text-[13px]">
                  <div>
                    <span className="font-medium text-[var(--dx-navy)]">{a.name}</span>
                    <span className="ml-2 text-[12px] text-[var(--dx-text-secondary)] tabular-nums">
                      NPR {formatNpr(BigInt(a.sellingPricePaisa))}
                    </span>
                  </div>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={a.isPublicAddon}
                      onChange={(e) => setAddons((arr) => arr.map((x) => x.id === a.id ? { ...x, isPublicAddon: e.target.checked } : x))}
                      className="accent-[var(--dx-brand)]"
                    />
                    <span>Show on website</span>
                  </label>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tab 4: Gallery & Media */}
      {tab === 'gallery' && (
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><ImagePlus className="h-4 w-4 text-[var(--dx-brand)]" /> Add Gallery Photo</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={addGalleryItem} className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <Label>Upload Image (JPEG, PNG, WebP · max 5 MB)</Label>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleFileUpload(e.target.files?.[0] ?? null)}
                    className="mt-1 block w-full text-[12.5px]"
                  />
                  <p className="mt-1 text-[11px] text-[var(--dx-text-muted)]">
                    Local dev storage adapter (magic-byte validated &amp; EXIF stripped).
                  </p>
                </div>
                <div>
                  <Label>Image URL</Label>
                  <Input value={newGal.imageUrl} onChange={(e) => setNewGal({ ...newGal, imageUrl: e.target.value })} placeholder="Upload an image or paste an HTTPS URL" required />
                </div>
                <div>
                  <Label>Category</Label>
                  <SelectNative value={newGal.category} onChange={(e) => setNewGal({ ...newGal, category: e.target.value as GalleryCategoryKey })}>
                    {GALLERY_CATEGORIES.map((c) => <option key={c} value={c}>{GALLERY_CATEGORY_LABELS[c]}</option>)}
                  </SelectNative>
                </div>
                <div>
                  <Label>Title</Label>
                  <Input value={newGal.title} onChange={(e) => setNewGal({ ...newGal, title: e.target.value })} required />
                </div>
                <div>
                  <Label>Accessible Alt Text</Label>
                  <Input value={newGal.altText} onChange={(e) => setNewGal({ ...newGal, altText: e.target.value })} required />
                </div>
                <div>
                  <Label>Caption (Optional)</Label>
                  <Input value={newGal.caption} onChange={(e) => setNewGal({ ...newGal, caption: e.target.value })} />
                </div>
                <div className="flex items-center justify-between md:col-span-2">
                  <label className="inline-flex items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={newGal.isFeatured} onChange={(e) => setNewGal({ ...newGal, isFeatured: e.target.checked })} className="accent-[var(--dx-brand)]" />
                    Feature on homepage
                  </label>
                  <Button type="submit" disabled={busy}>Add to Gallery</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {gallery.map((g) => (
              <Card key={g.id} className="overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={g.imageUrl} alt={g.altText} className="h-40 w-full object-cover" />
                <CardContent className="p-3 space-y-2 text-[12.5px]">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium text-[var(--dx-navy)]">{g.title}</div>
                      <div className="text-[11px] text-[var(--dx-text-muted)]">{GALLERY_CATEGORY_LABELS[g.category]}</div>
                    </div>
                    <Badge tone={g.isPublished ? 'success' : 'neutral'}>{g.isPublished ? 'Live' : 'Hidden'}</Badge>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <button type="button" onClick={() => toggleGalleryPublish(g.id, g.isPublished)} className="text-[12px] font-medium text-[var(--dx-brand)] hover:underline cursor-pointer">
                      {g.isPublished ? 'Hide' : 'Show'}
                    </button>
                    <button type="button" onClick={() => removeGalleryItem(g.id)} className="inline-flex items-center gap-1 text-[12px] text-[var(--dx-danger)] hover:underline cursor-pointer">
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Tab 5: Contact, SEO & Legal */}
      {tab === 'contact' && draft && (
        <Card>
          <CardHeader><CardTitle>Contact Details, SEO &amp; Legal Notices</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div><Label>Phone</Label><Input value={draft.contact.phone} onChange={(e) => setDraft({ ...draft, contact: { ...draft.contact, phone: e.target.value } })} /></div>
            <div><Label>WhatsApp Digits</Label><Input value={draft.contact.whatsapp} onChange={(e) => setDraft({ ...draft, contact: { ...draft.contact, whatsapp: e.target.value } })} /></div>
            <div><Label>Email</Label><Input value={draft.contact.email} onChange={(e) => setDraft({ ...draft, contact: { ...draft.contact, email: e.target.value } })} /></div>
            <div><Label>Opening Hours</Label><Input value={draft.contact.openingHours} onChange={(e) => setDraft({ ...draft, contact: { ...draft.contact, openingHours: e.target.value } })} /></div>
            <div className="md:col-span-2"><Label>Address</Label><Input value={draft.contact.address} onChange={(e) => setDraft({ ...draft, contact: { ...draft.contact, address: e.target.value } })} /></div>
            <div><Label>SEO Title</Label><Input value={draft.seo.title} onChange={(e) => setDraft({ ...draft, seo: { ...draft.seo, title: e.target.value } })} /></div>
            <div><Label>SEO Description</Label><Input value={draft.seo.description} onChange={(e) => setDraft({ ...draft, seo: { ...draft.seo, description: e.target.value } })} /></div>
            <div className="md:col-span-2">
              <Label>Privacy Policy</Label>
              <textarea rows={3} value={draft.legal.privacyBody} onChange={(e) => setDraft({ ...draft, legal: { ...draft.legal, privacyBody: e.target.value } })} className="w-full rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] p-2.5 text-[13px]" />
            </div>
            <div className="md:col-span-2">
              <Label>Terms &amp; Conditions</Label>
              <textarea rows={3} value={draft.legal.termsBody} onChange={(e) => setDraft({ ...draft, legal: { ...draft.legal, termsBody: e.target.value } })} className="w-full rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] p-2.5 text-[13px]" />
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
