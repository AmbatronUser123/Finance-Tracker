import React, { useEffect, useMemo, useState } from 'react';
import { Category, Income, TransactionSource } from '../types';
import { formatMoney } from '../src/utils/currency';
import { formatCycleRange, getCycleEnd } from '../src/utils/payCycle';

interface NewCycleWizardProps {
  newStart: string;       // first day of the new cycle ('YYYY-MM-DD')
  paydayDay: number;
  sources: TransactionSource[];
  categories: Category[];
  incomes: Income[];
  onComplete: (input: {
    balances: Record<string, number>;
    counted: Record<string, boolean>;
    incomes: { description: string; amount: number; sourceId: string }[];
  }) => void;
  onSkip: () => void;
  onCancel: () => void;
}

interface IncomeRow {
  description: string;
  amount: string;
  sourceId: string;
}

const fieldClass =
  'w-full p-2 bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none';
const labelClass = 'block mb-1 text-xs text-slate-500 dark:text-slate-400';
const sectionTitle = 'text-base font-semibold text-slate-900 dark:text-slate-100';

const toNumber = (value: string) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : NaN;
};

const NewCycleWizard: React.FC<NewCycleWizardProps> = ({ newStart, paydayDay, sources, categories, incomes, onComplete, onSkip, onCancel }) => {
  // What the app expects each source to hold: its balance minus what you logged as spent from it this cycle
  const expected = useMemo(() => {
    const spent: Record<string, number> = {};
    categories.forEach(c => c.expenses.forEach(e => {
      spent[e.sourceId] = (spent[e.sourceId] || 0) + e.amount;
    }));
    return Object.fromEntries(sources.map(s => [s.id, (s.balance || 0) - (spent[s.id] || 0)])) as Record<string, number>;
  }, [sources, categories]);

  const [balances, setBalances] = useState<Record<string, string>>(() =>
    Object.fromEntries(sources.map(s => [s.id, String(Math.round(expected[s.id]))]))
  );
  const [counted, setCounted] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(sources.map(s => [s.id, true]))
  );
  const [rows, setRows] = useState<IncomeRow[]>(() => {
    const lastSource = incomes[0] && sources.some(s => s.id === incomes[0].sourceId) ? incomes[0].sourceId : sources[0]?.id ?? '';
    return [{ description: 'Salary', amount: '', sourceId: lastSource }];
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const balancesValid = sources.every(s => !Number.isNaN(toNumber(balances[s.id])));
  const carryTotal = sources.reduce((sum, s) => sum + (counted[s.id] && !Number.isNaN(toNumber(balances[s.id])) ? toNumber(balances[s.id]) : 0), 0);
  const incomeTotal = rows.reduce((sum, r) => sum + (toNumber(r.amount) > 0 ? toNumber(r.amount) : 0), 0);
  const unexplained = sources.reduce((sum, s) => sum + (Number.isNaN(toNumber(balances[s.id])) ? 0 : toNumber(balances[s.id]) - expected[s.id]), 0);

  const updateRow = (index: number, patch: Partial<IncomeRow>) =>
    setRows(prev => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  const removeRow = (index: number) =>
    setRows(prev => (prev.length === 1 ? [{ description: '', amount: '', sourceId: prev[0].sourceId }] : prev.filter((_, i) => i !== index)));
  const addRow = () => setRows(prev => [...prev, { description: '', amount: '', sourceId: prev[prev.length - 1]?.sourceId ?? sources[0]?.id ?? '' }]);

  const start = () => {
    if (!balancesValid) return;
    onComplete({
      balances: Object.fromEntries(sources.map(s => [s.id, toNumber(balances[s.id])])),
      counted,
      incomes: rows
        .filter(r => toNumber(r.amount) > 0)
        .map(r => ({ description: r.description, amount: toNumber(r.amount), sourceId: r.sourceId })),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-cycle-title"
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-800 shadow-xl p-6 space-y-6"
      >
        <div>
          <h2 id="new-cycle-title" className="text-xl font-semibold text-slate-900 dark:text-slate-100">Start your new pay cycle</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {formatCycleRange(newStart, getCycleEnd(newStart, paydayDay), true)}. Your current cycle will be archived and stays in Reports.
          </p>
        </div>

        {/* 1. Carried over */}
        <div className="space-y-3">
          <div>
            <h3 className={sectionTitle}>1. Money carried over</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Type what is really in each source right now, before this cycle's income. Untick a source (like savings) to keep it out of this cycle's budget.
            </p>
          </div>
          {sources.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">You have no sources yet. Add one on the Sources page.</p>
          ) : (
            <div className="space-y-3">
              {sources.map(s => {
                const value = toNumber(balances[s.id]);
                const diff = Number.isNaN(value) ? 0 : value - expected[s.id];
                return (
                  <div key={s.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-900 dark:text-slate-100">{s.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">The app expects {formatMoney(expected[s.id])}</p>
                      </div>
                      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={counted[s.id]}
                          onChange={(e) => setCounted(prev => ({ ...prev, [s.id]: e.target.checked }))}
                          className="h-4 w-4 rounded border-slate-300 text-accent-600 focus:ring-accent-500"
                        />
                        Count in budget
                      </label>
                    </div>
                    <div className="mt-2">
                      <label className={labelClass} htmlFor={`bal-${s.id}`}>Actual balance now</label>
                      <input
                        id={`bal-${s.id}`}
                        type="number"
                        value={balances[s.id]}
                        onChange={(e) => setBalances(prev => ({ ...prev, [s.id]: e.target.value }))}
                        className={fieldClass}
                      />
                      {Math.abs(diff) >= 1 && (
                        <p className="mt-1 text-xs text-amber-600 dark:text-amber-300">
                          {diff > 0 ? '+' : '-'}{formatMoney(Math.abs(diff))} compared with what the app expected
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
              {Math.abs(unexplained) >= 1 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  In total your real balances are {formatMoney(Math.abs(unexplained))} {unexplained > 0 ? 'higher' : 'lower'} than the app expected.
                  {unexplained < 0 ? ' That usually means some spending or fees were never logged.' : ' That usually means some income or a transfer was never logged.'}
                </p>
              )}
            </div>
          )}
        </div>

        {/* 2. Income */}
        {sources.length > 0 && (
          <div className="space-y-3">
            <div>
              <h3 className={sectionTitle}>2. Income for this cycle</h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Add your wages, including a raise or any other income you already received. You can leave this empty and add income later.
              </p>
            </div>
            {rows.map((row, index) => (
              <div key={index} className="grid grid-cols-1 sm:grid-cols-[1fr_9rem_9rem_auto] gap-2 items-end">
                <div>
                  <label className={labelClass} htmlFor={`inc-desc-${index}`}>Description</label>
                  <input id={`inc-desc-${index}`} value={row.description} onChange={(e) => updateRow(index, { description: e.target.value })} placeholder="e.g. Salary" className={fieldClass} />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`inc-amount-${index}`}>Amount</label>
                  <input id={`inc-amount-${index}`} type="number" min="0" value={row.amount} onChange={(e) => updateRow(index, { amount: e.target.value })} placeholder="0" className={fieldClass} />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`inc-source-${index}`}>Paid into</label>
                  <select id={`inc-source-${index}`} value={row.sourceId} onChange={(e) => updateRow(index, { sourceId: e.target.value })} className={fieldClass}>
                    {sources.map(s => (<option key={s.id} value={s.id}>{s.name}</option>))}
                  </select>
                </div>
                <button type="button" onClick={() => removeRow(index)} aria-label="Remove this income" className="p-2 text-slate-500 hover:text-red-500">✕</button>
              </div>
            ))}
            <button type="button" onClick={addRow} className="text-sm font-medium text-accent-600 dark:text-accent-300 hover:underline">
              + Add another income
            </button>
          </div>
        )}

        {/* Summary */}
        <div className="rounded-lg bg-slate-50 dark:bg-slate-700/50 p-3 text-sm text-slate-700 dark:text-slate-200 space-y-1">
          <p>Carried over: <span className="font-semibold">{formatMoney(carryTotal)}</span></p>
          <p>New income: <span className="font-semibold">{formatMoney(incomeTotal)}</span></p>
          <p>Budget for this cycle: <span className="font-semibold">{formatMoney(carryTotal + incomeTotal)}</span></p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-3">
            <button type="button" onClick={onCancel} className="px-3 py-2 text-sm text-slate-600 dark:text-slate-300 hover:underline">
              Not now
            </button>
            <button
              type="button"
              onClick={onSkip}
              title="The app works out the carry-over itself and leaves your source balances as they are"
              className="px-3 py-2 text-sm text-slate-600 dark:text-slate-300 hover:underline"
            >
              Skip details
            </button>
          </div>
          <button
            type="button"
            onClick={start}
            disabled={!balancesValid}
            className="px-5 py-2 rounded-lg bg-accent-600 text-white text-sm font-semibold hover:bg-accent-700 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-accent-400"
          >
            Start new cycle
          </button>
        </div>
      </div>
    </div>
  );
};

export default NewCycleWizard;
