import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export function PhaseNotice({
  title,
  phase,
  description,
  features,
}: {
  title: string;
  phase: string;
  description: string;
  features: string[];
}) {
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
          {title}
        </h1>
        <Badge tone="neutral">{phase}</Badge>
      </div>
      <Card>
        <CardContent className="space-y-4 p-5 text-[13px] text-[var(--dx-text-secondary)]">
          <p className="leading-relaxed">{description}</p>
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 list-disc pl-5 text-[var(--dx-navy)]">
            {features.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <p className="border-t border-[var(--dx-border)] pt-3 text-[12px]">
            Phase 1 foundation is active. Interactive workflows for this section will be implemented in {phase} after Phase 1 review and sign-off (no fake buttons or simulated responses).
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
