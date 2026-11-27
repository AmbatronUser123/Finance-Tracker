import React, { useMemo, useState } from 'react';
import {
  FiRefreshCw, FiCheck, FiAlertTriangle,
  FiTrendingUp, FiTrendingDown, FiClock, FiRotateCcw,
} from 'react-icons/fi';

type RSource = { id: string; name: string; balance?: number; saldo?: number };
type LogRow = { sourceId: string; name: string; from: number; to: number };
type LogEntry = { id: string; at: number; rows: LogRow[] };

const LOG_KEY = 'ft.reconcile.log.v1';
const SEEN_KEY = 'ft.reconcile.verified.v1';
const BIG = 50000;

const fmt = (n: number) => 'Rp' + Math.round(n).toLocaleString('id-ID');
const balOf = (s: RSource) => Number(s.balance ?? s.saldo ?? 0);

const readLog = (): LogEntry[] => {
  try { const r = localStorage.getItem(LOG_KEY); return r ? JSON.parse(r) : []; } catch { return []; }
};
const writeLog = (l: LogEntry[]) => { try { localStorage.setItem(LOG_KEY, JSON.stringify(l.slice(0, 50))); } catch {} };
const readSeen = (): Record<string, number> => {
  try { const r = localStorage.getItem(SEEN_KEY); return r ? JSON.parse(r) : {}; } catch { return {}; }
};
const writeSeen = (s: Record<string, number>) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch {} };

function parseAmount(raw: string): number | null {
  if (!raw || !raw.trim()) return null;
  let s = raw.toLowerCase().replace(/rp/g, '').replace(/\s/g, '');
  let mult = 1;
  const m = s.match(/(jt|juta|rb|ribu|k|m)$/);
  if (m) {
    const u = m[1];
    mult = u === 'jt' || u === 'juta' || u === 'm' ? 1000000 : 1000;
    s = s.slice(0, -u.length);
  }
  s = s.replace(/[^\d.,-]/g, '');
  if (!s) return null;
  if (mult > 1) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes('.')) {
    const p = s.split('.');
    s = p.length > 2 || (p[1] && p[1].length === 3) ? s.replace(/\./g, '') : s.replace(',', '.');
  } else s = s.replace(',', '.');
  const n = Number(s) * mult;
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

const daysAgo = (t: number) => Math.floor((Date.now() - t) / 86400000);

const field =
  'h-10 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm tabular-nums text-slate-900 dark:text-slate-100 outline-none focus:border-accent-600 focus:ring-2 focus:ring-accent-600/20 transition';
const btn = 'h-10 px-4 rounded-lg text-sm font-medium transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2';
const primary = btn + ' bg-accent-600 text-white hover:bg-accent-700';
const ghost = btn + ' border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800';

const Delta: React.FC<{ d: number }> = ({ d }) => {
  if (d === 0) return <span className="text-xs text-slate-400">matches</span>;
  const up = d > 0;
  return (
    <span className={'inline-flex items-center gap-1 text-xs font-semibold tabular-nums ' + (up ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400')}>
      {up ? <FiTrendingUp /> : <FiTrendingDown />}{up ? '+' : '−'}{fmt(Math.abs(d))}
    </span>
  );
};

const ReconcilePanel: React.FC<{
  sources: RSource[];
  onApply: (sourceId: string, name: string, newBalance: number) => void;
}> = ({ sources, onApply }) => {
  const [real, setReal] = useState<Record<string, string>>({});
  const [log, setLog] = useState<LogEntry[]>(readLog);
  const [seen, setSeen] = useState<Record<string, number>>(readSeen);
  const [showLog, setShowLog] = useState(false);
  const [flash, setFlash] = useState('');

  const rows = useMemo(() => sources.map(s => {
    const from = balOf(s);
    const raw = real[s.id] ?? '';
    const parsed = raw === '' ? null : parseAmount(raw);
    const to = parsed === null ? from : parsed;
    return { s, from, raw, parsed, to, d: to - from, changed: raw !== '' && parsed !== null && parsed !== from };
  }), [sources, real]);

  const pending = rows.filter(r => r.changed);
  const invalid = rows.some(r => r.raw !== '' && r.parsed === null);
  const trackerTotal = rows.reduce((a, r) => a + r.from, 0);
  const realTotal = rows.reduce((a, r) => a + r.to, 0);
  const net = realTotal - trackerTotal;
  const big = pending.filter(r => Math.abs(r.d) >= BIG);

  const matchAll = () => {
    const next: Record<string, string> = {};
    sources.forEach(s => { next[s.id] = String(balOf(s)); });
    setReal(next);
  };

  const apply = () => {
    if (!pending.length || invalid) return;
    const entry: LogEntry = {
      id: 'r' + Date.now(),
      at: Date.now(),
      rows: pending.map(r => ({ sourceId: r.s.id, name: r.s.name, from: r.from, to: r.to })),
    };
    pending.forEach(r => onApply(r.s.id, r.s.name, r.to));
    const nextLog = [entry, ...log];
    setLog(nextLog); writeLog(nextLog);
    const nextSeen = { ...seen };
    sources.forEach(s => { nextSeen[s.id] = Date.now(); });
    setSeen(nextSeen); writeSeen(nextSeen);
    setReal({});
    setFlash(`${entry.rows.length} balance${entry.rows.length > 1 ? 's' : ''} matched to reality.`);
    window.setTimeout(() => setFlash(''), 4000);
  };

  const undo = (entry: LogEntry) => {
    entry.rows.forEach(r => onApply(r.sourceId, r.name, r.from));
    const nextLog = log.filter(e => e.id !== entry.id);
    setLog(nextLog); writeLog(nextLog);
    const nextSeen = { ...seen };
    entry.rows.forEach(r => { delete nextSeen[r.sourceId]; });
    setSeen(nextSeen); writeSeen(nextSeen);
    setFlash('Reconciliation undone.');
    window.setTimeout(() => setFlash(''), 4000);
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
      <style>{`
        .rc-scroll::-webkit-scrollbar{width:10px}
        .rc-scroll::-webkit-scrollbar-track{background:transparent}
        .rc-scroll::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:99px;border:3px solid transparent;background-clip:content-box}
        .rc-scroll::-webkit-scrollbar-thumb:hover{background:#94a3b8;background-clip:content-box}
        .dark .rc-scroll::-webkit-scrollbar-thumb{background:#334155;background-clip:content-box}
      `}</style>

      <header className="px-5 pt-5 pb-4 border-b border-slate-200 dark:border-slate-700">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Match balances to reality</h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Open each wallet, type what it actually shows. Gaps are saved as visible adjustments.
            </p>
          </div>
          <button type="button" onClick={matchAll} className={ghost + ' h-9 px-3 text-xs'}>
            <FiRefreshCw /> All match
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 px-3 py-2.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Tracker total</div>
            <div className="text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">{fmt(trackerTotal)}</div>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 px-3 py-2.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Real total</div>
            <div className="text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">{fmt(realTotal)}</div>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 px-3 py-2.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Drift</div>
            <div className="mt-0.5"><Delta d={net} /></div>
          </div>
        </div>
      </header>

      <div className="rc-scroll max-h-[52vh] overflow-y-auto px-5 py-4">
        {sources.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-3 py-8 text-center text-sm text-slate-400">
            No sources yet — add one in Sources first.
          </p>
        ) : (
          <ul className="space-y-2">
            {rows.map(r => {
              const t = seen[r.s.id];
              const stale = !t || daysAgo(t) >= 7;
              return (
                <li key={r.s.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="sm:flex-1 min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{r.s.name}</div>
                      <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums">
                        <span>Tracker {fmt(r.from)}</span>
                        <span className={'inline-flex items-center gap-1 ' + (stale ? 'text-amber-600 dark:text-amber-400 font-medium' : '')}>
                          <FiClock />{t ? (daysAgo(t) === 0 ? 'today' : daysAgo(t) + 'd ago') : 'never checked'}
                        </span>
                      </div>
                    </div>
                    <div className="sm:w-40">
                      <input className={field} inputMode="decimal" autoComplete="off"
                        aria-label={'Real balance for ' + r.s.name} placeholder={String(r.from)}
                        value={r.raw}
                        onChange={e => setReal(p => ({ ...p, [r.s.id]: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') apply(); }} />
                    </div>
                    <div className="sm:w-28 sm:text-right">
                      {r.raw !== '' && r.parsed === null
                        ? <span className="text-xs text-red-600 dark:text-red-400">Invalid</span>
                        : <Delta d={r.d} />}
                    </div>
                  </div>
                  {r.changed && Math.abs(r.d) >= BIG && (
                    <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                      <FiAlertTriangle className="mt-0.5 shrink-0" />
                      Large gap — check for a missed transfer or an unrecorded admin fee.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <footer className="px-5 py-4 border-t border-slate-200 dark:border-slate-700">
        {flash && (
          <p role="status" className="mb-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            {flash}
          </p>
        )}
        {big.length > 0 && (
          <p className="mb-3 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
            <FiAlertTriangle className="mt-0.5 shrink-0" />
            {big.length} gap{big.length > 1 ? 's' : ''} over {fmt(BIG)} will be recorded and stay visible in history.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={primary} disabled={!pending.length || invalid} onClick={apply}>
            <FiCheck /> Apply {pending.length || ''} change{pending.length === 1 ? '' : 's'}
          </button>
          <button type="button" className={ghost} disabled={!pending.length} onClick={() => setReal({})}>Clear</button>
          <span className="flex-1" />
          <button type="button" className={ghost + ' h-9 px-3 text-xs'} onClick={() => setShowLog(v => !v)}>
            History ({log.length})
          </button>
        </div>
        <p className="mt-3 text-xs text-slate-400">
          Cycle resets never touch these balances. Only budgets restart — wallet money carries over.
        </p>

        {showLog && (
          <div className="mt-4 rc-scroll max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-200 dark:divide-slate-700">
            {log.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-slate-400">No reconciliations yet.</p>
            ) : log.map(e => (
              <div key={e.id} className="px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {new Date(e.at).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    {' · '}{e.rows.length} source{e.rows.length > 1 ? 's' : ''}
                  </span>
                  <button type="button" onClick={() => undo(e)}
                    className="inline-flex items-center gap-1 text-xs text-accent-600 hover:underline">
                    <FiRotateCcw /> Undo
                  </button>
                </div>
                <ul className="mt-1 space-y-0.5">
                  {e.rows.map(r => (
                    <li key={r.sourceId} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-300 truncate">{r.name}</span>
                      <span className="tabular-nums text-slate-400">{fmt(r.from)} → {fmt(r.to)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </footer>
    </section>
  );
};

export default ReconcilePanel;