'use client';

import * as React from 'react';
import { Printer, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface BeoRow {
  id: string;
  beoNumber: string;
  versionNo: number;
  status: string;
  bookingCode: string;
  eventTitle: string;
  eventDateBs: string;
  eventDateAd: string;
  shiftType: string;
  hallName: string;
  guaranteedGuests: number;
  bufferGuests: number;
  vegCount: number;
  nonVegCount: number;
  foodPrepNotes: string | null;
  decorationNotes: string | null;
}

export function BeosClient({
  initialBeos,
  canManage,
}: {
  initialBeos: BeoRow[];
  canManage: boolean;
}) {
  const [beos, setBeos] = React.useState(initialBeos);

  async function refresh() {
    const res = await fetch('/api/venue/beos');
    if (res.ok) {
      const json = (await res.json()) as { beos: BeoRow[] };
      setBeos(json.beos);
    }
  }

  async function approve(id: string) {
    const res = await fetch(`/api/venue/beos/${id}/approve`, { method: 'POST' });
    if (res.ok) await refresh();
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
          Banquet Event Orders (BEO)
        </h1>
        <p className="text-[13px] text-[var(--dx-text-secondary)]">
          Department-specific operational execution sheets (Kitchen, Decoration, Floor, Management). Strictly zero pricing or margin exposure.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {beos.length === 0 ? (
          <Card><CardContent className="p-8 text-center text-[13px] text-[var(--dx-text-secondary)]">No Banquet Event Orders created yet.</CardContent></Card>
        ) : (
          beos.map((b) => (
            <Card key={b.id}>
              <CardHeader>
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle>{b.eventTitle}</CardTitle>
                    <Badge tone={b.status === 'APPROVED' ? 'success' : b.status === 'SUPERSEDED' ? 'neutral' : 'warning'}>
                      {b.status}
                    </Badge>
                  </div>
                  <div className="text-[11.5px] font-mono text-[var(--dx-text-muted)] mt-0.5">
                    {b.beoNumber} · v{b.versionNo} · {b.hallName} · {b.eventDateBs} BS
                  </div>
                </div>
                {canManage && b.status === 'DRAFT' && (
                  <Button size="sm" onClick={() => void approve(b.id)}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-3 text-[12.5px]">
                <div className="grid grid-cols-4 gap-2 rounded-[6px] bg-[var(--dx-surface-muted)] p-2.5 text-center tabular-nums">
                  <div><div className="text-[10px] uppercase text-[var(--dx-text-muted)]">Guaranteed</div><div className="font-bold">{b.guaranteedGuests}</div></div>
                  <div><div className="text-[10px] uppercase text-[var(--dx-text-muted)]">Buffer</div><div className="font-bold">+{b.bufferGuests}</div></div>
                  <div><div className="text-[10px] uppercase text-[var(--dx-text-muted)]">Veg</div><div className="font-bold text-[var(--dx-brand)]">{b.vegCount}</div></div>
                  <div><div className="text-[10px] uppercase text-[var(--dx-text-muted)]">Non-Veg</div><div className="font-bold text-[var(--dx-navy)]">{b.nonVegCount}</div></div>
                </div>
                {b.foodPrepNotes && <p><strong className="text-[var(--dx-navy)]">Kitchen:</strong> {b.foodPrepNotes}</p>}
                {b.decorationNotes && <p><strong className="text-[var(--dx-navy)]">Decor:</strong> {b.decorationNotes}</p>}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(['all', 'kitchen', 'decoration', 'floor', 'management'] as const).map((dept) => (
                    <a
                      key={dept}
                      href={`/api/venue/beos/${b.id}/pdf?dept=${dept}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1 rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-2.5 text-[11.5px] font-medium text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)] capitalize"
                    >
                      <Printer className="h-3 w-3" /> {dept} PDF
                    </a>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
