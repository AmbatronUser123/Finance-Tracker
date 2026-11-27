import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FiX, FiArrowLeft, FiCheck, FiPlus, FiTrash2,
  FiAlertTriangle, FiRefreshCw, FiTrendingUp, FiTrendingDown, FiCalendar,
} from 'react-icons/fi';

export type WizardSource = { id: string; name: string; balance?: number; saldo?: number };
export type ExtraIncome = { id: string; label: string; amount: number; sourceId: string };
export type Adjustment = { sourceId: string; name: string; from: number; to: number; delta: number };
export type NewCycleResult = {
  income: number;
  salarySourceId: string;
  extras: ExtraIncome[];
  adjustments: Adjustment[];
  paydayDay: number;
  totalIn: number;
  carryTotal: number;
};

const fmt = (n: number) => 'Rp' + Math.round(n).toLocaleString('id-ID');
const trackerOf = (s: WizardSource) => Number(s.balance ?? s.saldo ?? 0);
const BIG = 50000;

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

const field =
  'h-11 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-accent-600 focus:ring-2 focus:ring-accent-600/20 transition';
const btn = 'h-11 px-4 rounded-lg text-sm font-medium transition disabled:opacity-40 disabled:cursor-not-allowed';
const primary = btn + ' bg-accent-600 text-white hover:bg-accent-700 inline-flex items-center justify-center gap-2';
const ghost = btn + ' border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-2';

const Diff: React.FC<{ delta: number }> = ({ delta }) => {
  if (delta === 0) return <span className="text-xs text-slate-400">matches</span>;
  const up = delta > 0;
  return (
    <span className={'inline-flex items-center gap-1 text-xs font-medium tabular-nums ' + (up ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400')}>
      {up ? <FiTrendingUp /> : <FiTrendingDown />}
      {up ? '+' : '−'}{fmt(Math.abs(delta))}
    </span>
  );
};

const NewCycleWizard: React.FC<{
  open: boolean;
  onClose: () => void;
  sources: WizardSource[];
  lastCycleIncome: number;
  paydayDay?: number;
  onConfirm: (r: NewCycleResult) => void;
}> = ({ open, onClose, sources, lastCycleIncome, paydayDay = 1, onConfirm }) => {
  const [step, setStep] = useState(0);
  const [incomeStr, setIncomeStr] = useState('');
  const [salarySource, setSalarySource] = useState('');
  const [payday, setPayday] = useState(paydayDay);
  const [extras, setExtras] = useState<{ id: string; label: string; amountStr: string; sourceId: string }[]>([]);
  const [real, setReal] = useState<Record<string, string>>({});
  const [askDiscard, setAskDiscard] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setIncomeStr(lastCycleIncome ? String(lastCycleIncome) : '');
    setSalarySource('');
    setPayday(paydayDay);
    setExtras([]);
    setReal({});
    setAskDiscard(false);
  }, [open, lastCycleIncome, paydayDay]);

  const income = parseAmount(incomeStr);
  const dirty =
    incomeStr !== String(lastCycleIncome || '') ||
    salarySource !== '' ||
    extras.length > 0 ||
    Object.values(real).some(v => v !== '');

  const extraRows = useMemo(() => extras.map(e => ({ ...e, amount: parseAmount(e.amountStr) })), [extras]);
  const extrasValid = extraRows.every(e => e.label.trim() !== '' && e.amount !== null && e.sourceId !== '');
  const extrasTotal = extraRows.reduce((s, e) => s + (e.amount ?? 0), 0);
  const totalIn = (income ?? 0) + extrasTotal;

  const rows = useMemo(
    () => sources.map(s => {
      const from = trackerOf(s);
      const raw = real[s.id] ?? '';
      const parsed = raw === '' ? null : parseAmount(raw);
      const to = parsed === null ? from : parsed;
      return { s, from, raw, parsed, to, delta: to - from, touched: raw !== '' && parsed !== null && parsed !== from };
    }),
    [sources, real]
  );

  const adjustments: Adjustment[] = rows
    .filter(r => r.touched)
    .map(r => ({ sourceId: r.s.id, name: r.s.name, from: r.from, to: r.to, delta: r.delta }));
  const carryTotal = rows.reduce((s, r) => s + r.to, 0);
  const bigOnes = adjustments.filter(a => Math.abs(a.delta) >= BIG);
  const step0Ok = income !== null && extrasValid && (sources.length === 0 || salarySource !== '');

  const requestClose = () => { if (dirty && step < 2) setAskDiscard(true); else onClose(); };

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); requestClose(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, dirty, step]);

  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [step]);

  if (!open) return null;

  const addExtra = () =>
    setExtras(p => [...p, {
      id: 'x' + Date.now() + Math.random().toString(36).slice(2, 6),
      label: '', amountStr: '', sourceId: sources[0]?.id ?? '',
    }]);

  const matchAll = () => {
    const next: Record<string, string> = {};
    sources.forEach(s => { next[s.id] = String(trackerOf(s)); });
    setReal(next);
  };

  const confirm = () => {
    onConfirm({
      income: income ?? 0,
      salarySourceId: salarySource,
      extras: extraRows.map(e => ({ id: e.id, label: e.label.trim(), amount: e.amount ?? 0, sourceId: e.sourceId })),
      adjustments,
      paydayDay: payday,
      totalIn,
      carryTotal,
    });
  };

  const steps = ['Money in', 'Carryover', 'Review'];

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4">
      <style>{`
        .ncw-scroll::-webkit-scrollbar{width:10px}
        .ncw-scroll::-webkit-scrollbar-track{background:transparent}
        .ncw-scroll::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:99px;border:3px solid transparent;background-clip:content-box}
        .ncw-scroll::-webkit-scrollbar-thumb:hover{background:#94a3b8;background-clip:content-box}
        .dark .ncw-scroll::-webkit-scrollbar-thumb{background:#334155;background-clip:content-box}
        .dark .ncw-scroll::-webkit-scrollbar-thumb:hover{background:#475569;background-clip:content-box}
      `}</style>

      <div role="dialog" aria-modal="true" aria-label="Start a new pay cycle"
        className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden">

        <header className="shrink-0 px-5 pt-5 pb-4 border-b border-slate-200 dark:border-slate-700">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Start a new cycle</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">Confirm what came in, then match your wallets to real life.</p>
            </div>
            <button type="button" onClick={requestClose} aria-label="Close"
              className="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-600 dark:hover:text-slate-200">
              <FiX className="w-5 h-5" />
            </button>
          </div>
          <ol className="mt-4 flex items-center gap-2">
            {steps.map((label, i) => (
              <li key={label} className="flex-1">
                <div className={'h-1 rounded-full transition-colors ' + (i <= step ? 'bg-accent-600' : 'bg-slate-200 dark:bg-slate-700')} />
                <span className={'mt-1.5 block text-xs ' + (i === step ? 'text-slate-900 dark:text-slate-100 font-medium' : 'text-slate-400')}>
                  {i + 1}. {label}
                </span>
              </li>
            ))}
          </ol>
        </header>

        <div ref={bodyRef} className="ncw-scroll flex-1 overflow-y-auto px-5 py-5">
          {step === 0 && (
            <div className="space-y-6">
              <div>
                <label htmlFor="ncw-income" className="block text-sm font-medium text-slate-900 dark:text-slate-100">
                  Wages for this cycle
                </label>
                <p className="mt-0.5 mb-2 text-xs text-slate-500 dark:text-slate-400">
                  Last cycle: {fmt(lastCycleIncome)}. Change it if you got a raise or a different amount.
                </p>
                <input id="ncw-income" className={field + ' text-base tabular-nums'} inputMode="decimal" autoComplete="off"
                  value={incomeStr} onChange={e => setIncomeStr(e.target.value)} placeholder="7500000 or 7,5jt" />
                <div className="mt-1.5 flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-400">Accepts 7500000, 7.500.000, 7,5jt</span>
                  <span className="font-medium tabular-nums text-slate-700 dark:text-slate-300">{income === null ? '—' : fmt(income)}</span>
                </div>
                {lastCycleIncome > 0 && income !== null && income !== lastCycleIncome && (
                  <div className="mt-2"><Diff delta={income - lastCycleIncome} /></div>
                )}
                {sources.length > 0 && (
                  <select className={field + ' mt-3 sm:w-56'} value={salarySource}
                    onChange={e => setSalarySource(e.target.value)} aria-label="Wallet wages arrive in">
                    <option value="">Wages arrive in…</option>
                    {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-3">
                  <label className="text-sm font-medium text-slate-900 dark:text-slate-100">Other money coming in</label>
                  <button type="button" onClick={addExtra} className={ghost + ' h-9 px-3 text-xs'}><FiPlus /> Add</button>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Bonus, freelance, THR, refund — anything on top of wages.</p>

                {extras.length === 0 ? (
                  <p className="mt-3 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-3 py-4 text-center text-xs text-slate-400">
                    Nothing extra this cycle.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-3">
                    {extras.map((e, i) => {
                      const parsed = parseAmount(e.amountStr);
                      return (
                        <li key={e.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input className={field + ' sm:flex-1'} placeholder="Label (e.g. Freelance)" value={e.label}
                              onChange={ev => setExtras(p => p.map((x, j) => j === i ? { ...x, label: ev.target.value } : x))} />
                            <input className={field + ' sm:w-36 tabular-nums'} inputMode="decimal" placeholder="500rb" value={e.amountStr}
                              onChange={ev => setExtras(p => p.map((x, j) => j === i ? { ...x, amountStr: ev.target.value } : x))} />
                            <select className={field + ' sm:w-36'} value={e.sourceId}
                              onChange={ev => setExtras(p => p.map((x, j) => j === i ? { ...x, sourceId: ev.target.value } : x))}>
                              <option value="">Into…</option>
                              {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                            <button type="button" aria-label="Remove" onClick={() => setExtras(p => p.filter((_, j) => j !== i))}
                              className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-400 hover:text-red-600 hover:border-red-300">
                              <FiTrash2 />
                            </button>
                          </div>
                          {e.amountStr !== '' && (
                            <p className="mt-1.5 text-xs text-slate-400 tabular-nums">{parsed === null ? 'Not a valid amount' : fmt(parsed)}</p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div>
                <label htmlFor="ncw-payday" className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-slate-100">
                  <FiCalendar className="text-slate-400" /> Payday
                </label>
                <p className="mt-0.5 mb-2 text-xs text-slate-500 dark:text-slate-400">Move it if payday lands earlier or later this month.</p>
                <select id="ncw-payday" className={field + ' sm:w-40'} value={payday} onChange={e => setPayday(Number(e.target.value))}>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map(d => <option key={d} value={d}>Day {d}</option>)}
                </select>
              </div>

              <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 px-4 py-3 flex items-center justify-between">
                <span className="text-sm text-slate-500 dark:text-slate-400">Total coming in</span>
                <span className="text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">{fmt(totalIn)}</span>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Open each wallet and type what it <span className="text-slate-900 dark:text-slate-100 font-medium">actually</span> shows.
                  Leave a row blank to keep the tracker's number.
                </p>
                <button type="button" onClick={matchAll} className={ghost + ' h-9 px-3 text-xs shrink-0'}><FiRefreshCw /> All match</button>
              </div>

              {sources.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-3 py-6 text-center text-sm text-slate-400">
                  No sources yet — add one in Sources first.
                </p>
              ) : (
                <ul className="space-y-2">
                  {rows.map(r => (
                    <li key={r.s.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <div className="sm:flex-1 min-w-0">
                          <div className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">{r.s.name}</div>
                          <div className="text-xs text-slate-400 tabular-nums">Tracker: {fmt(r.from)}</div>
                        </div>
                        <div className="sm:w-44">
                          <input className={field + ' tabular-nums'} inputMode="decimal" autoComplete="off"
                            aria-label={'Real balance for ' + r.s.name} placeholder={String(r.from)}
                            value={r.raw} onChange={e => setReal(p => ({ ...p, [r.s.id]: e.target.value }))} />
                        </div>
                        <div className="sm:w-28 sm:text-right">
                          {r.raw !== '' && r.parsed === null
                            ? <span className="text-xs text-red-600 dark:text-red-400">Invalid</span>
                            : <Diff delta={r.delta} />}
                        </div>
                      </div>
                      {r.touched && Math.abs(r.delta) >= BIG && (
                        <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                          <FiAlertTriangle className="mt-0.5 shrink-0" />
                          Big gap — worth checking for a missed transfer or fee before you continue.
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 px-4 py-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-slate-500 dark:text-slate-400">Carrying into the new cycle</span>
                  <span className="text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">{fmt(carryTotal)}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Adjustments to record</span>
                  <span className="tabular-nums text-slate-500 dark:text-slate-400">{adjustments.length}</span>
                </div>
              </div>

              <p className="text-xs text-slate-400">
                Wallet balances are never reset by a cycle. Only budgets restart — your money carries over.
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-200 dark:divide-slate-700">
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-sm text-slate-500 dark:text-slate-400">
                    Wages → {sources.find(s => s.id === salarySource)?.name ?? '—'}
                  </span>
                  <span className="text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100">{fmt(income ?? 0)}</span>
                </div>
                {extraRows.map(e => (
                  <div key={e.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-sm text-slate-500 dark:text-slate-400 truncate">
                      {e.label} → {sources.find(s => s.id === e.sourceId)?.name ?? '—'}
                    </span>
                    <span className="text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100">{fmt(e.amount ?? 0)}</span>
                  </div>
                ))}
                <div className="px-4 py-3 flex items-center justify-between bg-slate-50 dark:bg-slate-900/60">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">Total in</span>
                  <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">{fmt(totalIn)}</span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between">
                  <span className="text-sm text-slate-500 dark:text-slate-400">Payday</span>
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">Day {payday}</span>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100">Balance adjustments</h3>
                {adjustments.length === 0 ? (
                  <p className="mt-2 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-3 py-4 text-center text-xs text-slate-400">
                    Every wallet matches the tracker. Nothing to adjust.
                  </p>
                ) : (
                  <>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Each gap is saved as a visible Adjustment entry — nothing is overwritten silently.
                    </p>
                    <ul className="mt-2 rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-200 dark:divide-slate-700">
                      {adjustments.map(a => (
                        <li key={a.sourceId} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm text-slate-900 dark:text-slate-100 truncate">{a.name}</div>
                            <div className="text-xs text-slate-400 tabular-nums">{fmt(a.from)} → {fmt(a.to)}</div>
                          </div>
                          <Diff delta={a.delta} />
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>

              {bigOnes.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
                  <FiAlertTriangle className="mt-0.5 shrink-0" />
                  <span>{bigOnes.length} adjustment{bigOnes.length > 1 ? 's are' : ' is'} larger than {fmt(BIG)}. They'll still be recorded and stay visible in your history.</span>
                </div>
              )}

              <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 px-4 py-3 flex items-center justify-between">
                <span className="text-sm text-slate-500 dark:text-slate-400">Starting balance next cycle</span>
                <span className="text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">{fmt(carryTotal + totalIn)}</span>
              </div>
            </div>
          )}
        </div>

        <footer className="shrink-0 border-t border-slate-200 dark:border-slate-700 px-5 py-4">
          {askDiscard ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <span className="text-sm text-slate-600 dark:text-slate-300 flex-1">Discard what you entered?</span>
              <div className="flex gap-2">
                <button type="button" className={ghost} onClick={() => setAskDiscard(false)}>Keep editing</button>
                <button type="button" className={btn + ' bg-red-600 text-white hover:bg-red-700'} onClick={onClose}>Discard</button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {step > 0
                ? <button type="button" className={ghost} onClick={() => setStep(s => s - 1)}><FiArrowLeft /> Back</button>
                : <button type="button" className={ghost} onClick={requestClose}>Cancel</button>}
              <span className="flex-1" />
              {step < 2 ? (
                <button type="button" className={primary} disabled={step === 0 && !step0Ok} onClick={() => setStep(s => s + 1)}>
                  Continue
                </button>
              ) : (
                <button type="button" className={primary} onClick={confirm}><FiCheck /> Start cycle</button>
              )}
            </div>
          )}
        </footer>
      </div>
    </div>
  );
};

export default NewCycleWizard;