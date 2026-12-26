'use client';

import * as React from 'react';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  GALLERY_CATEGORY_LABELS,
  type GalleryCategoryKey,
} from '@/modules/venue/website-config';
import type { PublicGalleryItemDto } from '@/modules/venue/public-projections';

export function PublicGalleryClient({ items }: { items: PublicGalleryItemDto[] }) {
  const [activeCategory, setActiveCategory] = React.useState<'ALL' | GalleryCategoryKey>('ALL');
  const [lightboxIdx, setLightboxIdx] = React.useState<number | null>(null);

  const presentCategories = React.useMemo(() => {
    const set = new Set<GalleryCategoryKey>();
    for (const i of items) set.add(i.category);
    return Array.from(set);
  }, [items]);

  const filtered = React.useMemo(
    () => (activeCategory === 'ALL' ? items : items.filter((i) => i.category === activeCategory)),
    [items, activeCategory],
  );

  React.useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') setLightboxIdx((i) => (i === null ? null : (i + 1) % filtered.length));
      if (e.key === 'ArrowLeft')
        setLightboxIdx((i) => (i === null ? null : (i - 1 + filtered.length) % filtered.length));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, filtered.length]);

  const current = lightboxIdx !== null ? filtered[lightboxIdx] : null;

  return (
    <div>
      {/* Filter tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#e9dfd0] pb-6" role="tablist" aria-label="Gallery categories">
        <button
          type="button"
          role="tab"
          aria-selected={activeCategory === 'ALL'}
          onClick={() => { setActiveCategory('ALL'); setLightboxIdx(null); }}
          className={`h-10 px-4 text-[12px] font-semibold uppercase tracking-[0.08em] transition-colors cursor-pointer ${
            activeCategory === 'ALL'
              ? 'bg-[#1d3029] text-[#f8f5ef]'
              : 'border border-[#e9dfd0] bg-white text-[#292724] hover:border-[#1d3029]'
          }`}
        >
          All ({items.length})
        </button>
        {presentCategories.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={activeCategory === cat}
            onClick={() => { setActiveCategory(cat); setLightboxIdx(null); }}
            className={`h-10 px-4 text-[12px] font-semibold uppercase tracking-[0.08em] transition-colors cursor-pointer ${
              activeCategory === cat
                ? 'bg-[#1d3029] text-[#f8f5ef]'
                : 'border border-[#e9dfd0] bg-white text-[#292724] hover:border-[#1d3029]'
            }`}
          >
            {GALLERY_CATEGORY_LABELS[cat]}
          </button>
        ))}
      </div>

      {/* Editorial Grid */}
      <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setLightboxIdx(idx)}
            className="group text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#aa8b55]"
          >
            <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#e9dfd0]">
              <Image
                src={item.imageUrl}
                alt={item.altText}
                fill
                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                className="object-cover transition-transform duration-700 group-hover:scale-[1.03]"
              />
            </div>
            <div className="mt-3">
              <p className="vp-label text-[#aa8b55]">{GALLERY_CATEGORY_LABELS[item.category]}</p>
              <p className="mt-1 font-editorial text-[22px] font-normal text-[#1d3029]">{item.title}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Accessible Keyboard Lightbox */}
      {current && lightboxIdx !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={current.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1d3029]/95 p-4 sm:p-8"
          onClick={() => setLightboxIdx(null)}
        >
          <button
            type="button"
            aria-label="Close lightbox"
            onClick={() => setLightboxIdx(null)}
            className="absolute right-4 top-4 inline-flex h-11 w-11 items-center justify-center border border-white/25 text-[#f8f5ef] hover:bg-white/10 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>

          {filtered.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous image"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((lightboxIdx - 1 + filtered.length) % filtered.length);
                }}
                className="absolute left-3 top-1/2 -translate-y-1/2 inline-flex h-11 w-11 items-center justify-center border border-white/25 text-[#f8f5ef] hover:bg-white/10 cursor-pointer sm:left-6"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Next image"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((lightboxIdx + 1) % filtered.length);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-11 w-11 items-center justify-center border border-white/25 text-[#f8f5ef] hover:bg-white/10 cursor-pointer sm:right-6"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          <div
            className="w-full max-w-4xl text-[#f8f5ef]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative aspect-[16/10] w-full overflow-hidden bg-black/25">
              <Image
                src={current.imageUrl}
                alt={current.altText}
                fill
                sizes="90vw"
                className="object-contain"
              />
            </div>
            <div className="mt-4 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
              <div>
                <p className="font-editorial text-[26px] font-normal">{current.title}</p>
                {current.caption && (
                  <p className="text-[14px] text-[#e9dfd0]/80">{current.caption}</p>
                )}
              </div>
              <span className="vp-tabular text-[12px] text-[#e9dfd0]/70">
                {lightboxIdx + 1} / {filtered.length}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
