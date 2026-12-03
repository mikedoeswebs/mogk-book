import type { CSSProperties, ReactNode } from 'react';
import { requireAdmin } from '@/lib/auth/require-user';
import { formatDateLong, londonToday } from '@/lib/format';
import { getLibrary } from '@/lib/library/data';
import {
  COVERAGE_BANDS,
  LIVE_PRACTICE_LIMIT,
  coverageBand,
  summarise,
  type Band,
  type CoverageRow,
  type Topic,
} from '@/lib/library/summary';
import { PracticeTable } from './PracticeTable';

export default async function PracticeLibraryPage() {
  await requireAdmin();
  const raw = await getLibrary();
  const today = londonToday();
  const lib = summarise(raw, today);
  const topicName = new Map(raw.topics.map((t) => [t.id, t.name]));

  return (
    <div className="space-y-10">
      <h1 className="text-2xl font-bold">Practice library</h1>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Up next</h2>
        <ol className="grid sm:grid-cols-3 gap-3">
          {lib.upNext.map((q, i) => (
            <li
              key={q.topic_id}
              className={`p-4 border rounded bg-surface ${i === 0 ? 'border-accent' : 'border-line'}`}
            >
              <div className="text-xs uppercase tracking-wide text-fg-muted">
                {i === 0 ? 'Next' : `Then ${i + 1}`}
              </div>
              <div className="font-heading font-bold text-xl mt-1">{q.name}</div>
              <div className="mt-2 text-accent font-heading font-bold uppercase">Stage {q.next_stage}</div>
              <div className="text-sm text-fg-muted mt-1">
                {q.last_covered
                  ? <>Last covered {weeksAgo(q.weeks)} ({formatDateLong(q.last_covered)})</>
                  : 'Never covered'}
                {' · '}covered {q.times_covered} {q.times_covered === 1 ? 'time' : 'times'}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Technique coverage</h2>
        <p className="text-sm text-fg-muted">
          Weeks since each technique was last trained, most neglected first. The second number is how many
          live practices train it.
        </p>
        <ul className="flex flex-wrap gap-2 text-xs" aria-label="Key">
          {(Object.keys(BAND) as Band[]).map((b) => (
            <li key={b} className={`px-2 py-1 rounded border ${BAND[b].cls}`}>
              {BAND[b].label} {BAND[b].range}
            </li>
          ))}
        </ul>
        <CoverageGrid groups={lib.coverage} />
        <h3 className="text-lg font-bold pt-2">Running threads</h3>
        <CoverageGrid groups={lib.threads} />
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Library health</h2>
        <p className="text-sm text-fg-muted">
          Live practices by primary topic. Main group counts practices marked main or both.
        </p>
        <Legend items={[STATUS_SEG.core, STATUS_SEG.tested, STATUS_SEG.draft]} />
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                <th>Topic</th>
                <th>Core</th>
                <th>Tested</th>
                <th>Draft</th>
                <th className="w-1/3">Split</th>
                <th>Main group</th>
                <th>Live</th>
              </tr>
            </thead>
            <tbody>
              {lib.topicStats.map((s) => (
                <tr key={s.topic.id}>
                  <td>{s.topic.name}</td>
                  <td>{s.core}</td>
                  <td>{s.tested}</td>
                  <td>{s.draft}</td>
                  <td>
                    <StackedBar
                      max={maxLive(lib.topicStats)}
                      segments={[
                        { ...STATUS_SEG.core, value: s.core },
                        { ...STATUS_SEG.tested, value: s.tested },
                        { ...STATUS_SEG.draft, value: s.draft },
                      ]}
                    />
                  </td>
                  <td>{s.suitsMain}</td>
                  <td className="whitespace-nowrap">
                    {s.live}
                    {s.overLimit && (
                      <span className="ml-2 px-1.5 py-0.5 rounded border border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-fg)] text-xs">
                        Over {LIVE_PRACTICE_LIMIT}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Practice balance</h2>
        <p className="text-sm text-fg-muted">Closed, semi-open and open live practices by primary topic.</p>
        <Legend items={[NATURE_SEG.closed, NATURE_SEG.semi_open, NATURE_SEG.open]} />
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                <th>Topic</th>
                <th>Closed</th>
                <th>Semi-open</th>
                <th>Open</th>
                <th className="w-1/2">Split</th>
              </tr>
            </thead>
            <tbody>
              {lib.topicStats.map((s) => (
                <tr key={s.topic.id}>
                  <td>{s.topic.name}</td>
                  <td>{s.closed}</td>
                  <td>{s.semi_open}</td>
                  <td>{s.open}</td>
                  <td>
                    <StackedBar
                      max={maxLive(lib.topicStats)}
                      segments={[
                        { ...NATURE_SEG.closed, value: s.closed },
                        { ...NATURE_SEG.semi_open, value: s.semi_open },
                        { ...NATURE_SEG.open, value: s.open },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">House practices</h2>
        {lib.house.length === 0 ? (
          <p className="text-sm text-fg-muted">No live house practices.</p>
        ) : (
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>House practice</th>
                  <th>Topic</th>
                  <th>Uses</th>
                  <th>Last used</th>
                </tr>
              </thead>
              <tbody>
                {lib.house.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.house_name ?? p.title}
                      {p.house_name && p.house_name !== p.title && (
                        <span className="block text-xs text-fg-muted">{p.title}</span>
                      )}
                    </td>
                    <td>{topicName.get(p.primary_topic) ?? p.primary_topic}</td>
                    <td>{p.uses}</td>
                    <td>{p.last_used ? formatDateLong(p.last_used) : <span className="text-fg-muted">Never</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <SessionsChart months={lib.months} />

      <section className="space-y-3">
        <h2 className="text-xl font-bold">All practices</h2>
        <PracticeTable
          rows={raw.practices.map((p) => ({ ...p, topic: topicName.get(p.primary_topic) ?? p.primary_topic }))}
        />
      </section>
    </div>
  );
}

function weeksAgo(w: number | null): string {
  if (w === null) return 'never';
  if (w === 0) return 'this week';
  return `${w} ${w === 1 ? 'week' : 'weeks'} ago`;
}

const BAND: Record<Band, { label: string; range: string; cls: string }> = {
  recent: {
    label: 'Recent',
    range: `(0–${COVERAGE_BANDS.recentMax} wks)`,
    cls: 'bg-[var(--ok-bg)] border-[var(--ok-line)] text-[var(--ok-fg)]',
  },
  stale: {
    label: 'Getting stale',
    range: `(${COVERAGE_BANDS.recentMax + 1}–${COVERAGE_BANDS.staleMax} wks)`,
    cls: 'bg-[var(--warn-bg)] border-[var(--warn-line)] text-[var(--warn-fg)]',
  },
  neglected: {
    label: 'Neglected',
    range: `(${COVERAGE_BANDS.staleMax + 1}+ wks)`,
    cls: 'bg-[var(--danger-bg)] border-[var(--danger-line)] text-[var(--danger-fg)]',
  },
  never: { label: 'Never trained', range: '', cls: 'border-dashed border-fg-muted text-fg-muted' },
};

function CoverageGrid({ groups }: { groups: { topic: Topic; techniques: CoverageRow[] }[] }) {
  return (
    <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
      {groups.map((g) => (
        <div key={g.topic.id} className="p-3 border border-line rounded bg-surface">
          <h4 className="font-bold mb-2">{g.topic.name}</h4>
          <ul className="space-y-1.5">
            {g.techniques.map((t) => {
              const band = coverageBand(t.weeks_since_trained);
              return (
                <li
                  key={t.technique_id}
                  className={`flex items-baseline gap-2 px-2 py-1 rounded border text-sm ${BAND[band].cls}`}
                >
                  <span className="flex-1">{t.technique}</span>
                  <span className="whitespace-nowrap text-xs">
                    {t.weeks_since_trained === null ? 'Never' : `${t.weeks_since_trained} wks`}
                    <span className="sr-only">, {BAND[band].label}</span>
                  </span>
                  <span
                    className="whitespace-nowrap text-xs opacity-75"
                    title={`${t.live_practices} live practices`}
                  >
                    {t.live_practices}
                    <span className="sr-only"> live practices</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

// Segments differ by fill pattern as well as colour, so the bars still read in
// greyscale or for colour-blind viewers.
type Seg = { label: string; style: CSSProperties };
const stripes = (c: string): CSSProperties => ({
  background: `repeating-linear-gradient(45deg, ${c} 0 3px, transparent 3px 7px)`,
  boxShadow: `inset 0 0 0 1px ${c}`,
});
const outline = (c: string): CSSProperties => ({ boxShadow: `inset 0 0 0 2px ${c}` });

const STATUS_SEG: Record<'core' | 'tested' | 'draft', Seg> = {
  core: { label: 'Core', style: { background: 'var(--accent)' } },
  tested: { label: 'Tested', style: stripes('var(--accent)') },
  draft: { label: 'Draft', style: outline('var(--fg-muted)') },
};
const NATURE_SEG: Record<'closed' | 'semi_open' | 'open', Seg> = {
  closed: { label: 'Closed', style: { background: 'var(--info-fg)' } },
  semi_open: { label: 'Semi-open', style: stripes('var(--info-fg)') },
  open: { label: 'Open', style: outline('var(--info-fg)') },
};

function maxLive(stats: { live: number }[]) {
  return Math.max(1, ...stats.map((s) => s.live));
}

function StackedBar({ segments, max }: { segments: (Seg & { value: number })[]; max: number }) {
  return (
    <div className="flex h-4 min-w-32 gap-px" aria-hidden="true">
      {segments.filter((s) => s.value > 0).map((s) => (
        <div
          key={s.label}
          className="rounded-sm"
          style={{ ...s.style, width: `${(s.value / max) * 100}%` }}
          title={`${s.label}: ${s.value}`}
        />
      ))}
    </div>
  );
}

function Legend({ items }: { items: Seg[] }) {
  return (
    <ul className="flex flex-wrap gap-4 text-xs text-fg-muted" aria-label="Key">
      {items.map((s) => (
        <li key={s.label} className="flex items-center gap-1.5">
          <span className="inline-block w-5 h-3 rounded-sm" style={s.style} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

const MONTH_INITIALS = 'JFMAMJJASOND';
const LEGACY_SEG: Seg = { label: 'Legacy plans', style: stripes('var(--fg-muted)') };
const NEW_SEG: Seg = { label: 'New plans', style: { background: 'var(--accent)' } };

function SessionsChart({ months }: { months: { month: string; legacy: number; current: number }[] }) {
  const max = Math.max(1, ...months.map((m) => m.legacy + m.current));
  const totals = months.reduce((a, m) => ({ legacy: a.legacy + m.legacy, current: a.current + m.current }), {
    legacy: 0,
    current: 0,
  });
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Sessions over time</h2>
      <p className="text-sm text-fg-muted">
        Session plans per month: {totals.legacy} legacy, {totals.current} new.
      </p>
      <Legend items={[LEGACY_SEG, NEW_SEG]} />
      <div className="overflow-x-auto">
        <ol className="flex items-end gap-1 min-w-[640px] pt-5">
          {months.map((m) => {
            const total = m.legacy + m.current;
            const [y, mm] = m.month.split('-');
            const label = new Date(`${m.month}-01T00:00:00`).toLocaleDateString('en-GB', {
              month: 'short',
              year: 'numeric',
            });
            return (
              <li key={m.month} className="flex-1 min-w-0 flex flex-col items-center">
                <span className="sr-only">{label}: {m.legacy} legacy, {m.current} new</span>
                <div className="h-32 w-full flex flex-col justify-end items-center" aria-hidden="true" title={`${label}: ${m.legacy} legacy, ${m.current} new`}>
                  {total > 0 && <span className="text-xs text-fg-muted mb-0.5">{total}</span>}
                  <BarPart seg={NEW_SEG} value={m.current} max={max} />
                  <BarPart seg={LEGACY_SEG} value={m.legacy} max={max} />
                </div>
                <span className="text-[10px] text-fg-muted mt-1" aria-hidden="true">
                  {MONTH_INITIALS[Number(mm) - 1]}
                </span>
                <span className="text-[10px] text-fg-muted h-3" aria-hidden="true">
                  {mm === '01' || m === months[0] ? y : ''}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

function BarPart({ seg, value, max }: { seg: Seg; value: number; max: number }): ReactNode {
  if (value === 0) return null;
  return <div className="w-full max-w-6 rounded-sm" style={{ ...seg.style, height: `${(value / max) * 6.5}rem` }} />;
}
