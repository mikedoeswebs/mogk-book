'use client';

import { useState } from 'react';
import { formatDateLong } from '@/lib/format';
import type { GroupType, PracticeRow, Status } from '@/lib/library/summary';

const STATUS_CLS: Record<Status, string> = {
  core: 'bg-accent text-accent-ink border-accent',
  tested: 'bg-[var(--info-bg)] text-[var(--info-fg)] border-[var(--info-line)]',
  draft: 'bg-[var(--warn-bg)] text-[var(--warn-fg)] border-[var(--warn-line)]',
  retired: 'text-fg-muted border-line',
};
const GROUP_LABEL: Record<GroupType, string> = { main: 'Main', academy: 'Academy', both: 'Both' };

export function PracticeTable({ rows }: { rows: (PracticeRow & { topic: string })[] }) {
  const [query, setQuery] = useState('');
  const [showRetired, setShowRetired] = useState(false);

  const q = query.trim().toLowerCase();
  const visible = rows
    .filter((r) => showRetired || r.status !== 'retired')
    .filter((r) => !q || r.title.toLowerCase().includes(q) || r.topic.toLowerCase().includes(q))
    .sort((a, b) => a.title.localeCompare(b.title));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex-1 min-w-56">
          <span className="sr-only">Search practices</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title or topic"
            className="w-full bg-surface border border-line rounded px-3 py-2"
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} />
          Show retired
        </label>
        <span className="text-sm text-fg-muted" aria-live="polite">
          {visible.length} of {rows.length}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table>
          <thead>
            <tr>
              <th>Title</th>
              <th>Topic</th>
              <th>Status</th>
              <th>Uses</th>
              <th>Last used</th>
              <th>Group</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id} className={r.status === 'retired' ? 'opacity-60' : undefined}>
                <td>{r.title}</td>
                <td>{r.topic}</td>
                <td>
                  <span className={`px-1.5 py-0.5 rounded border text-xs capitalize ${STATUS_CLS[r.status]}`}>
                    {r.status}
                  </span>
                </td>
                <td>{r.uses}</td>
                <td className="whitespace-nowrap">
                  {r.last_used ? formatDateLong(r.last_used) : <span className="text-fg-muted">Never</span>}
                </td>
                <td>{GROUP_LABEL[r.group_type]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
