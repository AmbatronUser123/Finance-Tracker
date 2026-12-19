import React, { useState, useMemo, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import Papa from 'papaparse';
import {
  Category,
  CategoryWithBudget,
  Goal,
  Expense,
  TransactionSource,
  MonthlyArchive,
  Income,
  Debt,
  DebtPayment,
} from '../types';
import { INITIAL_CATEGORIES, INITIAL_SOURCES } from '../constants';
import { useLocalStorage } from './useLocalStorage';
import { useToast } from '../contexts/ToastContext';
import { useDarkMode } from './useDarkMode';
import { AppSettings, DashboardSections, DEFAULT_SETTINGS, applyAppearance, mergeSettings } from '../src/utils/settings';
import { configureFormat } from '../src/utils/currency';
import { formatRupiah } from '../src/utils/currency';
import {
  daysBetween,
  todayKey,
  getCycleStart,
  getNextCycleStart,
  getCycleEnd,
  getDayBefore,
  formatCycleRange,
  ordinal,
} from '../src/utils/payCycle';

// Saves a backup file. On a phone this opens the share sheet (send it to Proton Drive, WhatsApp, email...);
// everywhere else, or if sharing isn't possible, it downloads the file normally.
const saveBackupFile = async (json: string) => {
  const filename = `finance-tracker-backup-${todayKey()}.json`;
  const file = new File([json], filename, { type: 'application/json' });
  const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (isPhone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Finance Tracker backup' });
      return;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return; // you closed the share sheet
      // anything else: fall back to a normal download below
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// All app-wide state and the handlers that mutate it, kept out of App.tsx
// so the component tree stays focused on rendering.
export function useFinanceApp() {
  const location = useLocation();
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [theme, toggleTheme] = useDarkMode();

  // ---- Personalization (Settings page) -------------------------------------------
  const [storedSettings, setStoredSettings] = useLocalStorage<Partial<AppSettings>>('appSettings', DEFAULT_SETTINGS);
  const settings = useMemo(() => mergeSettings(storedSettings), [storedSettings]);
  // Set during rendering, so every amount and date drawn below already uses the chosen formats.
  configureFormat({ currency: settings.currency, numberStyle: settings.numberStyle, dateStyle: settings.dateStyle });
  // Accent color, text size and compact layout are applied to the whole page before it is painted.
  React.useLayoutEffect(() => {
    applyAppearance(settings);
  }, [settings]);
  const updateSettings = (patch: Partial<AppSettings>) => setStoredSettings({ ...settings, ...patch });
  const updateDashboardSection = (key: keyof DashboardSections, value: boolean) =>
    setStoredSettings({ ...settings, dashboardSections: { ...settings.dashboardSections, [key]: value } });
  const resetSettings = () => setStoredSettings(DEFAULT_SETTINGS);
  const currentView = location.pathname.replace('/', '') || 'dashboard';

  const [income, setIncome] = useLocalStorage<number>('monthlyIncome', 0);
  const [categories, setCategories] = useLocalStorage<CategoryWithBudget[]>('categories', INITIAL_CATEGORIES as CategoryWithBudget[]);
  const [goals, setGoals] = useLocalStorage<Goal[]>('goals', []);
  const [sources, setSources] = useLocalStorage<TransactionSource[]>('sources', INITIAL_SOURCES);

  // A source's balance is the real money in it: expenses lower it, income and payments raise it.
  // All changes go through this one function so several changes can't overwrite each other.
  const adjustBalances = useCallback((deltas: Record<string, number>) => {
    setSources(prev => prev.map(s => (deltas[s.id] ? { ...s, balance: (s.balance || 0) + deltas[s.id] } : s)));
  }, [setSources]);

  // One-time conversion. Before this change a balance did not include spending, and the Sources page showed
  // "Sisa" = balance - spending. Now the balance IS that remaining amount, so each source gets its spending taken off once.
  React.useEffect(() => {
    try {
      if (window.localStorage.getItem('ft.balanceModel') === '2') return;
      const spentBy: Record<string, number> = {};
      categories.forEach(c => c.expenses.forEach(e => {
        spentBy[e.sourceId] = (spentBy[e.sourceId] || 0) + e.amount;
      }));
      if (Object.keys(spentBy).length > 0) {
        setSources(prev => prev.map(s => ({ ...s, balance: (s.balance || 0) - (spentBy[s.id] || 0) })));
      }
      window.localStorage.setItem('ft.balanceModel', '2');
    } catch { /* storage unavailable: nothing to convert */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [incomes, setIncomes] = useLocalStorage<Income[]>('incomes', []);
  const [debts, setDebts] = useLocalStorage<Debt[]>('debts', []);
  // A copy of what "Reset Current Cycle Data" removed, so the reset can be undone.
  const [lastReset, setLastReset] = useLocalStorage<{ at: string; cycleStart: string; categories: CategoryWithBudget[]; incomes: Income[]; income: number } | null>('ft.lastReset.v1', null);
  // Pay cycle: payday (day of month, 0 = not set yet), the date the current cycle started,
  // and the leftover money carried over from the previous cycle.
  const [paydayDay, setPaydayDay] = useLocalStorage<number>('paydayDay', 0);
  const [cycleStart, setCycleStart] = useLocalStorage<string>('cycleStart', '');
  // The regular payday this cycle belongs to. It differs from cycleStart only when salary arrived early.
  const [cycleAnchor, setCycleAnchor] = useLocalStorage<string>('cycleAnchor', '');
  const [carryOver, setCarryOver] = useLocalStorage<number>('carryOver', 0);
  const [monthlyArchives, setMonthlyArchives] = useLocalStorage<MonthlyArchive[]>('monthlyArchives', []);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // When set, the "New pay cycle" screen is shown for the cycle starting on this date.
  const [pendingCycleStart, setPendingCycleStart] = useState<string | null>(null);
  const [pendingCycleAnchor, setPendingCycleAnchor] = useState<string | null>(null);

  // ---- First-run guide ---------------------------------------------------------
  // There is no login, so "new device" means "this browser has no saved data yet".
  // A device that already has data (people using the app before this guide existed) never sees it automatically.
  const [isExistingDevice] = useState(() => {
    try {
      return ['categories', 'incomes', 'monthlyArchives', 'goals'].some(k => window.localStorage.getItem(k) !== null);
    } catch {
      return false;
    }
  });
  const [onboardingSeen, setOnboardingSeen] = useLocalStorage<boolean>('onboardingSeen', isExistingDevice);
  const [onboardingManualOpen, setOnboardingManualOpen] = useState(false);

  // Save the decision straight away, so reloading before closing the guide doesn't count as "seen".
  React.useEffect(() => {
    try {
      if (window.localStorage.getItem('onboardingSeen') === null) setOnboardingSeen(isExistingDevice);
    } catch { /* storage unavailable: nothing to save */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showOnboarding = !onboardingSeen || onboardingManualOpen;
  const closeOnboarding = useCallback(() => {
    setOnboardingSeen(true);
    setOnboardingManualOpen(false);
  }, [setOnboardingSeen]);
  const openOnboarding = useCallback(() => setOnboardingManualOpen(true), []);
  const [isCategoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryWithBudget | null>(null);
  const [viewingCategory, setViewingCategory] = useState<CategoryWithBudget | null>(null);

  const totalLoggedIncome = useMemo(() => {
    return incomes.reduce((acc, inc) => acc + (inc.amount || 0), 0);
  }, [incomes]);

  // Everything received in this cycle (salary, side jobs, ...) adds up; leftover from the last cycle is on top.
  const cycleIncome = totalLoggedIncome > 0 ? totalLoggedIncome : income;
  const effectiveIncome = cycleIncome + carryOver;

  const totalSourceBalance = useMemo(() => {
    return sources.reduce((acc, s) => acc + (s.balance || 0), 0);
  }, [sources]);

  // Income assigned to specific categories is added to those categories only.
  // Everything else (including money carried over) is split across all categories by percentage, as before.
  const assignedByCategory = useMemo(() => {
    const ids = new Set(categories.map(c => c.id));
    const totals: Record<string, number> = {};
    incomes.forEach(inc => {
      const parts = (inc.allocations || []).filter(a => ids.has(a.categoryId) && a.amount > 0);
      const sum = parts.reduce((t, a) => t + a.amount, 0);
      if (sum <= 0) return;
      const scale = sum > inc.amount ? inc.amount / sum : 1; // never assign more than the income itself
      parts.forEach(a => {
        totals[a.categoryId] = (totals[a.categoryId] || 0) + a.amount * scale;
      });
    });
    return totals;
  }, [incomes, categories]);

  const assignedTotal = useMemo(
    () => Object.values(assignedByCategory).reduce((t, n) => t + n, 0),
    [assignedByCategory]
  );

  // Recompute category planned/budget when income, assignments or percentages change
  React.useEffect(() => {
    const pool = (effectiveIncome || 0) - assignedTotal;
    setCategories(prev => {
      let changed = false;
      const updated = prev.map(cat => {
        const planned = pool * (cat.allocation / 100) + (assignedByCategory[cat.id] || 0);
        if (cat.planned !== planned || cat.budget !== planned) {
          changed = true;
          return { ...cat, planned, budget: planned } as CategoryWithBudget;
        }
        return cat;
      });
      return changed ? updated : prev;
    });
  }, [effectiveIncome, assignedTotal, assignedByCategory, categories, setCategories]);

  const totalExpenses = useMemo(() => {
    return categories.reduce((sum, cat) => sum + (cat.spent || 0), 0);
  }, [categories]);

  const totalSavings = useMemo(() => {
    return effectiveIncome - totalExpenses;
  }, [effectiveIncome, totalExpenses]);

  const handleNavigation = useCallback((view: string) => {
    navigate(`/${view}`);
    if (mobileMenuOpen) {
      setMobileMenuOpen(false);
    }
  }, [navigate, mobileMenuOpen]);

  const handleAddExpense = (expense: Omit<Expense, 'id'>) => {
    const category = categories.find(c => c.id === expense.categoryId);
    if (category) {
      const newExpense = { ...expense, id: Date.now().toString() };
      const updatedCategory = {
        ...category,
        spent: category.spent + newExpense.amount,
        expenses: [...category.expenses, newExpense],
      };
      setCategories(categories.map(c => c.id === expense.categoryId ? updatedCategory : c));
      adjustBalances({ [newExpense.sourceId]: -newExpense.amount });
      addToast({ type: 'success', message: 'Expense added!' });
    }
  };

  const handleEditExpense = useCallback((updated: Expense) => {
    // Give the old amount back to the old source and take the new amount from the new one.
    const original = categories.flatMap(c => c.expenses).find(e => e.id === updated.id);
    if (original) {
      const deltas: Record<string, number> = {};
      deltas[original.sourceId] = (deltas[original.sourceId] || 0) + original.amount;
      deltas[updated.sourceId] = (deltas[updated.sourceId] || 0) - updated.amount;
      adjustBalances(deltas);
    }
    setCategories(prev => {
      let originalCategoryId: string | null = null;
      let originalExpense: Expense | null = null;
      prev.forEach(cat => {
        const exp = cat.expenses.find(e => e.id === updated.id);
        if (exp) {
          originalCategoryId = cat.id;
          originalExpense = exp;
        }
      });

      if (!originalExpense || !originalCategoryId) {
        addToast({ type: 'error', message: 'Original expense not found.' });
        return prev;
      }

      if (originalCategoryId !== updated.categoryId) {
        return prev.map(cat => {
          if (cat.id === originalCategoryId) {
            const newExpenses = cat.expenses.filter(e => e.id !== updated.id);
            const newSpent = Math.max(0, cat.spent - originalExpense!.amount);
            return { ...cat, expenses: newExpenses, spent: newSpent };
          }
          if (cat.id === updated.categoryId) {
            const newExpenses = [...cat.expenses, { ...updated }];
            const newSpent = cat.spent + updated.amount;
            return { ...cat, expenses: newExpenses, spent: newSpent };
          }
          return cat;
        });
      }

      return prev.map(cat => {
        if (cat.id !== originalCategoryId) return cat;
        const newExpenses = cat.expenses.map(e => (e.id === updated.id ? { ...e, ...updated } : e));
        const delta = (updated.amount || 0) - (originalExpense!.amount || 0);
        const newSpent = Math.max(0, cat.spent + delta);
        return { ...cat, expenses: newExpenses, spent: newSpent };
      });
    });
    addToast({ type: 'success', message: 'Expense updated!' });
  }, [categories, setCategories, adjustBalances, addToast]);

  const handleDeleteExpense = useCallback((expenseId: string) => {
    let found = false;
    let deleted: { expense: Expense; categoryId: string } | null = null;
    const updated = categories.map(cat => {
      const exp = cat.expenses.find(e => e.id === expenseId);
      if (exp) {
        found = true;
        const newExpenses = cat.expenses.filter(e => e.id !== expenseId);
        const newSpent = Math.max(0, cat.spent - exp.amount);
        deleted = { expense: exp, categoryId: cat.id };
        return { ...cat, expenses: newExpenses, spent: newSpent };
      }
      return cat;
    });
    const removed = categories.flatMap(c => c.expenses).find(e => e.id === expenseId);
    if (found) {
      setCategories(updated);
      if (removed) adjustBalances({ [removed.sourceId]: removed.amount });
      addToast({
        type: 'info',
        message: 'Expense removed.',
        action: {
          text: 'Undo',
          onClick: () => {
            if (removed) adjustBalances({ [removed.sourceId]: -removed.amount });
            setCategories(prev => prev.map(cat => {
              if (deleted && cat.id === deleted.categoryId) {
                return {
                  ...cat,
                  expenses: [...cat.expenses, deleted.expense],
                  spent: cat.spent + deleted.expense.amount,
                };
              }
              return cat;
            }));
          }
        }
      });
    } else {
      addToast({ type: 'error', message: 'Expense not found.' });
    }
  }, [categories, setCategories, adjustBalances, addToast]);

  const handleAddSource = useCallback((name: string, balance: number = 0) => {
    const newSource: TransactionSource = { id: `src-${Date.now()}`, name, balance };
    setSources(prev => [...prev, newSource]);
    addToast({ type: 'success', message: 'Source added!' });
  }, [setSources, addToast]);

  const handleEditSource = useCallback((id: string, name: string, balance: number) => {
    setSources(prev => prev.map(s => (s.id === id ? { ...s, name, balance } : s)));
    addToast({ type: 'success', message: 'Source updated!' });
  }, [setSources, addToast]);

  const handleDeleteSource = useCallback((id: string) => {
    const isUsed =
      categories.some(cat => cat.expenses.some(e => e.sourceId === id)) ||
      debts.some(d => d.sourceId === id || d.payments.some(p => p.sourceId === id));
    if (isUsed) {
      addToast({ type: 'error', message: 'Cannot delete source: it is used by some expenses or utang.' });
      return;
    }
    setSources(prev => prev.filter(s => s.id !== id));
    addToast({ type: 'info', message: 'Source deleted.' });
  }, [categories, debts, setSources, addToast]);

  const handleTransferSources = useCallback((fromId: string, toId: string, amount: number) => {
    if (!fromId || !toId || fromId === toId) {
      addToast({ type: 'error', message: 'Pilih sumber berbeda.' });
      return;
    }
    if (!(amount > 0)) {
      addToast({ type: 'error', message: 'Nominal transfer harus > 0.' });
      return;
    }
    setSources(prev => {
      const from = prev.find(s => s.id === fromId);
      const to = prev.find(s => s.id === toId);
      if (!from || !to) return prev;
      if ((from.balance || 0) < amount) {
        addToast({ type: 'error', message: 'Saldo sumber tidak mencukupi.' });
        return prev;
      }
      return prev.map(s => {
        if (s.id === fromId) return { ...s, balance: (s.balance || 0) - amount };
        if (s.id === toId) return { ...s, balance: (s.balance || 0) + amount };
        return s;
      });
    });
    addToast({ type: 'success', message: 'Transfer berhasil.' });
  }, [setSources, addToast]);

  const handleAddIncome = useCallback((incomeItem: Omit<Income, 'id' | 'date'> & { date?: string }) => {
    const newIncome: Income = {
      id: `inc-${Date.now()}`,
      description: incomeItem.description,
      amount: incomeItem.amount,
      sourceId: incomeItem.sourceId,
      date: incomeItem.date || new Date().toISOString(),
      allocations: incomeItem.allocations && incomeItem.allocations.length > 0 ? incomeItem.allocations : undefined,
    };
    setIncomes(prev => [newIncome, ...prev]);
    setSources(prev => prev.map(s => s.id === newIncome.sourceId ? { ...s, balance: (s.balance || 0) + newIncome.amount } : s));
    addToast({ type: 'success', message: 'Income added!' });
  }, [setIncomes, setSources, addToast]);

  const handleEditIncome = useCallback((updated: Income) => {
    setIncomes(prev => prev.map(i => i.id === updated.id ? { ...updated } : i));
    setSources(prev => {
      let original: Income | undefined = incomes.find(i => i.id === updated.id);
      if (!original) return prev;
      const arr = prev.map(s => {
        if (s.id === original!.sourceId && original!.sourceId !== updated.sourceId) {
          return { ...s, balance: (s.balance || 0) - original!.amount };
        }
        if (s.id === updated.sourceId && original!.sourceId !== updated.sourceId) {
          return { ...s, balance: (s.balance || 0) + updated.amount };
        }
        return s;
      });
      if (original.sourceId === updated.sourceId) {
        const delta = updated.amount - original.amount;
        return arr.map(s => s.id === updated.sourceId ? { ...s, balance: (s.balance || 0) + delta } : s);
      }
      return arr;
    });
    addToast({ type: 'success', message: 'Income updated!' });
  }, [incomes, setIncomes, setSources, addToast]);

  const handleDeleteIncome = useCallback((incomeId: string) => {
    let removed: Income | undefined;
    setIncomes(prev => {
      removed = prev.find(i => i.id === incomeId);
      return prev.filter(i => i.id !== incomeId);
    });
    if (removed) {
      setSources(prev => prev.map(s => s.id === removed!.sourceId ? { ...s, balance: Math.max(0, (s.balance || 0) - removed!.amount) } : s));
      addToast({ type: 'info', message: 'Income deleted.' });
    }
  }, [setIncomes, setSources, addToast]);

  // ---- Pay cycle -----------------------------------------------------------
  // A cycle runs from payday until the day before the next payday. When a new cycle
  // starts, the old one is archived (it stays available in Reports) and whatever money
  // is left over is carried into the new cycle. Sources and goals are left untouched.

  const currentCycle = useMemo(() => {
    if (!paydayDay || !cycleStart) return null;
    // The end comes from the payday this cycle belongs to: a cycle that started early still ends the day before the NEXT payday.
    return { start: cycleStart, end: getCycleEnd(cycleAnchor || cycleStart, paydayDay) };
  }, [paydayDay, cycleStart, cycleAnchor]);

  const archiveCycleAndStartNew = useCallback((newStart: string, newAnchor: string = newStart) => {
    if (!cycleStart) return;
    const leftover = effectiveIncome - totalExpenses;
    const archive: MonthlyArchive = {
      month: cycleStart, // unique key for this cycle (its start date)
      cycleStart,
      cycleEnd: getDayBefore(newStart),
      carriedIn: carryOver,
      income: effectiveIncome,
      categories: categories.map(c => ({ ...c })),
      goals: goals.map(g => ({ ...g })),
      sources: sources.map(s => ({ ...s })),
      incomes: incomes.map(i => ({ ...i })),
    };
    setMonthlyArchives(prev => [...prev.filter(a => a.month !== archive.month), archive]);
    setCategories(prev => prev.map(c => ({ ...c, spent: 0, expenses: [] })));
    setIncomes([]);
    setIncome(0);
    setCarryOver(leftover);
    setCycleStart(newStart);
    setCycleAnchor(newAnchor);
    const range = paydayDay ? formatCycleRange(newStart, getCycleEnd(newAnchor, paydayDay)) : '';
    addToast({
      type: 'info',
      message: leftover === 0
        ? `New pay cycle started (${range}).`
        : `New pay cycle started (${range}). ${formatRupiah(Math.abs(leftover))} ${leftover > 0 ? 'carried over' : 'overspent was deducted'}.`,
    });
  }, [cycleStart, effectiveIncome, totalExpenses, carryOver, categories, goals, sources, incomes, paydayDay,
      setMonthlyArchives, setCategories, setIncomes, setIncome, setCarryOver, setCycleStart, setCycleAnchor, addToast]);

  // Remembers the last cycle we rolled into, so the same rollover can never run twice.
  const lastRolledTo = React.useRef('');

  // Opens the "New pay cycle" screen for a cycle that starts on `start` and belongs to the payday `anchor`.
  const openNewCycle = useCallback((start: string, anchor: string) => {
    setPendingCycleStart(start);
    setPendingCycleAnchor(anchor);
  }, []);

  // Check on load, and again whenever the app regains focus (e.g. you open it the morning after payday).
  React.useEffect(() => {
    if (!paydayDay) return;
    const check = () => {
      const today = todayKey();
      const current = getCycleStart(today, paydayDay);
      if (!cycleStart) {
        setCycleStart(current);
        setCycleAnchor(current);
        return;
      }
      // Older versions saved an early start as a FUTURE date. Keep that date as the payday this cycle belongs to and start the cycle today.
      if (cycleStart > today) {
        setCycleAnchor(cycleAnchor || cycleStart);
        setCycleStart(today);
        return;
      }
      // A new cycle is due once the payday this cycle belongs to is behind us.
      if ((cycleAnchor || cycleStart) < current && lastRolledTo.current !== current) {
        lastRolledTo.current = current;
        openNewCycle(current, current); // asks for your wages and balances first (see NewCycleWizard)
      }
    };
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [paydayDay, cycleStart, cycleAnchor, setCycleStart, setCycleAnchor, openNewCycle]);

  const handleSetPayday = useCallback((day: number) => {
    const d = Math.round(day);
    if (!Number.isFinite(d) || d < 1 || d > 31) {
      addToast({ type: 'error', message: 'Enter a day between 1 and 31.' });
      return;
    }
    const start = getCycleStart(todayKey(), d);
    setPaydayDay(d);
    setCycleStart(start);
    setCycleAnchor(start);
    addToast({ type: 'success', message: `Payday set to the ${ordinal(d)}. Current cycle: ${formatCycleRange(start, getCycleEnd(start, d))}.` });
  }, [setPaydayDay, setCycleStart, setCycleAnchor, addToast]);

  const expectedCycleStart = paydayDay ? getCycleStart(todayKey(), paydayDay) : '';
  // "Behind" = a payday has passed but no new cycle was started yet (for example you chose "Not now").
  const isCycleOutOfSync = Boolean(paydayDay && cycleStart && (cycleAnchor || cycleStart) < expectedCycleStart);

  // Syncs the active pay cycle date back to today without archiving or wiping transactions.
  const handleSyncCycleToToday = useCallback(() => {
    if (!paydayDay) {
      addToast({ type: 'error', message: 'Set your payday first.' });
      return;
    }
    const realStart = getCycleStart(todayKey(), paydayDay);
    lastRolledTo.current = '';
    setCycleStart(realStart);
    setCycleAnchor(realStart);
    addToast({
      type: 'success',
      message: `Pay cycle synced to today (${formatCycleRange(realStart, getCycleEnd(realStart, paydayDay))}).`,
    });
  }, [paydayDay, setCycleStart, setCycleAnchor, addToast]);

  // Clears expenses and income in the current cycle without advancing the cycle date or archiving.
  // Puts back what the last reset removed (only while you are still in the same cycle).
  const handleRestoreLastReset = useCallback(() => {
    if (!lastReset || lastReset.cycleStart !== cycleStart) return;
    setCategories(lastReset.categories);
    setIncomes(lastReset.incomes);
    setIncome(lastReset.income);
    setLastReset(null);
    addToast({ type: 'success', message: 'Restored what the reset removed.' });
  }, [lastReset, cycleStart, setCategories, setIncomes, setIncome, setLastReset, addToast]);

  const lastResetAt = lastReset && lastReset.cycleStart === cycleStart ? lastReset.at : null;

  const handleResetCurrentCycleData = useCallback(() => {
    const expenseCount = categories.reduce((n, c) => n + c.expenses.length, 0);
    const spentTotal = categories.reduce((t, c) => t + c.expenses.reduce((sum, e) => sum + e.amount, 0), 0);
    if (expenseCount === 0 && incomes.length === 0) {
      addToast({ type: 'info', message: 'There is nothing to reset in this cycle.' });
      return;
    }
    const ok = window.confirm(
      `Delete ${expenseCount} expense${expenseCount === 1 ? '' : 's'} (${formatRupiah(spentTotal)}) and ${incomes.length} logged income${incomes.length === 1 ? '' : 's'} from the current cycle?\n\n` +
      'Nothing is archived. Your cycle dates, carried-over money, categories, sources, balances, goals and past reports stay as they are. You can undo this right after, or later from the Data page.'
    );
    if (!ok) return;

    // Keep a copy so the reset can be undone.
    const snapshot = {
      at: new Date().toISOString(),
      cycleStart,
      categories: categories.map(c => ({ ...c })),
      incomes: incomes.map(i => ({ ...i })),
      income,
    };
    setLastReset(snapshot);
    setCategories(prev => prev.map(c => ({ ...c, spent: 0, expenses: [] })));
    setIncomes([]);
    setIncome(0);
    addToast({
      type: 'info',
      message: 'Current cycle transactions and income cleared.',
      action: {
        text: 'Undo',
        onClick: () => {
          setCategories(snapshot.categories);
          setIncomes(snapshot.incomes);
          setIncome(snapshot.income);
          setLastReset(null);
        },
      },
    });
  }, [categories, incomes, income, cycleStart, setCategories, setIncomes, setIncome, setLastReset, addToast]);

  // Deletes an archived cycle report (with Undo).
  const handleDeleteArchive = useCallback((monthKey: string) => {
    const target = monthlyArchives.find(a => a.month === monthKey);
    if (!target) return;

    setMonthlyArchives(prev => prev.filter(a => a.month !== monthKey));
    addToast({
      type: 'info',
      message: 'Archived report deleted.',
      action: {
        text: 'Undo',
        onClick: () => {
          setMonthlyArchives(prev => [...prev.filter(a => a.month !== target.month), target]);
        },
      },
    });
  }, [monthlyArchives, setMonthlyArchives, addToast]);

  // For when your salary arrives before the usual payday.
  const handleStartNextCycleNow = useCallback(() => {
    if (!paydayDay || !cycleStart) {
      addToast({ type: 'error', message: 'Set your payday first.' });
      return;
    }
    const today = todayKey();
    const nextPayday = getNextCycleStart(cycleAnchor || cycleStart, paydayDay);
    let start: string;
    let anchor: string;
    if (nextPayday > today) {
      // Salary arrived early: the new cycle starts today and takes over the payday it replaces,
      // so nothing new starts on that payday.
      const daysEarly = daysBetween(today, nextPayday);
      if (daysEarly > 10 && !window.confirm(
        `Your next payday is ${daysEarly} days away. Start the new cycle now anyway?\n\nIt will start today and run until the day before the payday after that, so it will be a long cycle.`
      )) {
        return;
      }
      start = today;
      anchor = nextPayday;
    } else {
      start = getCycleStart(today, paydayDay);
      anchor = start;
    }
    if (start <= cycleStart) {
      addToast({ type: 'info', message: 'You are already in the latest pay cycle.' });
      return;
    }
    lastRolledTo.current = anchor;
    openNewCycle(start, anchor);
  }, [paydayDay, cycleStart, cycleAnchor, openNewCycle, addToast]);

  // Finish starting the new cycle with the details you typed in the "New pay cycle" screen.
  const handleCompleteNewCycle = (input: {
    balances: Record<string, number>;   // what is really in each source right now (before this cycle's income)
    counted: Record<string, boolean>;   // which sources count towards the budget's carried-over money
    incomes: { description: string; amount: number; sourceId: string }[];
  }) => {
    const newStart = pendingCycleStart;
    const newAnchor = pendingCycleAnchor ?? newStart;
    if (!newStart || !cycleStart) return;

    const archive: MonthlyArchive = {
      month: cycleStart,
      cycleStart,
      cycleEnd: getDayBefore(newStart),
      carriedIn: carryOver,
      income: effectiveIncome,
      categories: categories.map(c => ({ ...c })),
      goals: goals.map(g => ({ ...g })),
      sources: sources.map(s => ({ ...s })),
      incomes: incomes.map(i => ({ ...i })),
    };

    const newIncomes: Income[] = input.incomes
      .filter(i => i.amount > 0 && sources.some(s => s.id === i.sourceId))
      .map((i, index) => ({
        id: `inc-${Date.now()}-${index}`,
        description: i.description.trim() || 'Income',
        amount: i.amount,
        sourceId: i.sourceId,
        date: new Date(newStart).toISOString(),
      }));
    const received: Record<string, number> = {};
    newIncomes.forEach(i => {
      received[i.sourceId] = (received[i.sourceId] || 0) + i.amount;
    });
    const carry = sources.reduce((sum, s) => sum + (input.counted[s.id] ? (input.balances[s.id] ?? 0) : 0), 0);

    setMonthlyArchives(prev => [...prev.filter(a => a.month !== archive.month), archive]);
    setCategories(prev => prev.map(c => ({ ...c, spent: 0, expenses: [] })));
    setIncomes(newIncomes);
    setIncome(0);
    // Each source starts the cycle with the real balance you entered, plus any income paid into it.
    setSources(prev => prev.map(s => ({ ...s, balance: (input.balances[s.id] ?? s.balance ?? 0) + (received[s.id] || 0) })));
    setCarryOver(carry);
    setCycleStart(newStart);
    setCycleAnchor(newAnchor ?? newStart);
    setPendingCycleStart(null);
    setPendingCycleAnchor(null);
    const range = paydayDay ? formatCycleRange(newStart, getCycleEnd(newAnchor ?? newStart, paydayDay)) : '';
    addToast({
      type: 'success',
      message: `New pay cycle started (${range}). Budget: ${formatRupiah(carry + newIncomes.reduce((t, i) => t + i.amount, 0))}.`,
    });
  };

  // "Skip details": the app works out the carry-over itself and leaves your source balances as they are.
  const handleSkipNewCycleDetails = () => {
    const target = pendingCycleStart;
    const anchor = pendingCycleAnchor ?? target;
    setPendingCycleStart(null);
    setPendingCycleAnchor(null);
    if (target) archiveCycleAndStartNew(target, anchor ?? target);
  };

  const handleCancelNewCycle = () => {
    setPendingCycleStart(null);
    setPendingCycleAnchor(null);
  };


  const handleSaveCategory = useCallback((categoryData: Pick<Category, 'name' | 'allocation' | 'color' | 'icon'> & { id?: string }) => {
    if (categoryData.id) {
      setCategories(prev => prev.map(cat => cat.id === categoryData.id ? { ...cat, ...categoryData, planned: cat.planned, spent: cat.spent, expenses: cat.expenses } : cat));
      addToast({ type: 'success', message: 'Category updated!' });
    } else {
      const newCategory: CategoryWithBudget = {
        ...categoryData,
        id: `cat-${Date.now()}`,
        expenses: [],
        spent: 0,
        planned: 0,
        budget: 0,
        isActive: true
      };
      setCategories(prev => [...prev, newCategory]);
      addToast({ type: 'success', message: 'Category added!' });
    }
    setCategoryModalOpen(false);
    setEditingCategory(null);
  }, [setCategories, addToast]);

  const handleAddGoal = useCallback((goal: Omit<Goal, 'id' | 'currentAmount'>) => {
    setGoals(prev => [...prev, { ...goal, id: Date.now().toString(), currentAmount: 0 }]);
    addToast({ type: 'success', message: 'Goal added!' });
  }, [setGoals, addToast]);

  const handleUpdateGoal = useCallback((updatedGoal: Goal) => {
    setGoals(prev => prev.map(goal => goal.id === updatedGoal.id ? updatedGoal : goal));
    addToast({ type: 'success', message: 'Goal updated!' });
  }, [setGoals, addToast]);

  const handleDeleteGoal = useCallback((goalId: string) => {
    setGoals(prev => prev.filter(g => g.id !== goalId));
    addToast({ type: 'info', message: 'Goal deleted.' });
  }, [setGoals, addToast]);

  const handleDeleteCategory = useCallback((categoryId: string) => {
    setCategories(prev => prev.filter(cat => cat.id !== categoryId));
    addToast({ type: 'info', message: 'Category deleted.' });
  }, [setCategories, addToast]);

  const handleOpenModal = useCallback((category: Category | null = null) => {
    setEditingCategory(category as CategoryWithBudget | null);
    setCategoryModalOpen(true);
  }, []);

  const handleAllocationChange = (categoryId: string, newAllocation: number) => {
    const normalizedAllocation = Number.isFinite(newAllocation) ? Math.max(0, newAllocation) : 0;
    setCategories(prev =>
      prev.map(c => (c.id === categoryId ? { ...c, allocation: normalizedAllocation } : c))
    );
  };

  const handleAutoAdjustAllocation = () => {
    setCategories(prev => {
      if (prev.length === 0) return prev;

      const totalAlloc = prev.reduce((sum, cat) => sum + (cat.allocation || 0), 0);

      if (totalAlloc === 100) {
        const base = Math.floor(100 / prev.length);
        let remainder = 100 - base * prev.length;
        return prev.map((cat) => {
          const allocation = base + (remainder > 0 ? 1 : 0);
          if (remainder > 0) remainder -= 1;
          return { ...cat, allocation };
        });
      }

      const adjustableIndices = prev
        .map((cat, idx) => ({ idx, allocation: cat.allocation || 0 }))
        .filter(x => x.allocation > 0)
        .map(x => x.idx);

      if (adjustableIndices.length === 0) {
        const base = Math.floor(100 / prev.length);
        let remainder = 100 - base * prev.length;
        return prev.map((cat) => {
          const allocation = base + (remainder > 0 ? 1 : 0);
          if (remainder > 0) remainder -= 1;
          return { ...cat, allocation };
        });
      }

      const adjustableTotal = adjustableIndices.reduce((sum, idx) => sum + (prev[idx].allocation || 0), 0);
      if (adjustableTotal === 0) return prev;

      const raw = adjustableIndices.map((idx) => {
        const exact = ((prev[idx].allocation || 0) / adjustableTotal) * 100;
        const floored = Math.floor(exact);
        return { idx, exact, floored, frac: exact - floored };
      });

      let remaining = 100 - raw.reduce((sum, r) => sum + r.floored, 0);
      const withRemainder = [...raw].sort((a, b) => b.frac - a.frac);
      for (let i = 0; i < withRemainder.length && remaining > 0; i += 1) {
        withRemainder[i] = { ...withRemainder[i], floored: withRemainder[i].floored + 1 };
        remaining -= 1;
      }

      const nextAllocations = new Map<number, number>(
        withRemainder.map(r => [r.idx, r.floored])
      );

      return prev.map((cat, idx) => {
        if (!nextAllocations.has(idx)) return { ...cat, allocation: 0 };
        return { ...cat, allocation: nextAllocations.get(idx)! };
      });
    });

    const currentTotal = categories.reduce((sum, cat) => sum + (cat.allocation || 0), 0);
    if (currentTotal === 100) {
      addToast({ type: 'success', message: 'Allocations equalized.' });
    } else {
      addToast({ type: 'success', message: 'Allocations fixed to 100%.' });
    }
  };

  const handleViewCategory = (category: Category) => {
    setViewingCategory(category as CategoryWithBudget);
  };

  const handleExportData = (format: 'json' | 'pdf' | 'csv') => {
    const data = { categories, goals, income: cycleIncome, sources, incomes, debts, monthlyArchives, payCycle: { paydayDay, cycleStart, cycleAnchor, carryOver }, balanceModel: 2, exportedAt: new Date().toISOString() };

    if (format === 'json') {
      saveBackupFile(JSON.stringify(data, null, 2));
    }

    if (format === 'pdf') {
      const doc = new jsPDF();
      doc.text('Finance Report', 20, 10);

      autoTable(doc, {
        head: [['Category', 'Planned', 'Spent']],
        body: categories.map(c => [c.name, c.planned, c.spent]),
        startY: 20,
      });

      autoTable(doc, {
        head: [['Goal', 'Target', 'Current']],
        body: goals.map(g => [g.name, g.targetAmount, g.currentAmount]),
        startY: (doc as any).lastAutoTable.finalY + 10,
      });

      doc.save('finance-report.pdf');
    }

    if (format === 'csv') {
      const csv = Papa.unparse(categories.map(c => ({ Category: c.name, Planned: c.planned, Spent: c.spent })))
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.setAttribute('href', url);
      link.setAttribute('download', 'finance-data.csv');
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  const handleImportData = (importedData: any) => {
    // Compare the file with what is on this device, so you can tell which one is newer.
    const summarize = (cats: any[]) => {
      const all = (cats || []).flatMap((c: any) => c.expenses || []);
      const latest = all.map((e: any) => String(e.date || '').slice(0, 10)).filter(Boolean).sort().pop() || 'none';
      return { count: all.length, latest };
    };
    const fileInfo = summarize(importedData.categories);
    const deviceInfo = summarize(categories);
    const fileCycle = importedData.payCycle;
    const fromEarlierCycle = !!(
      fileCycle &&
      typeof fileCycle.paydayDay === 'number' && fileCycle.paydayDay >= 1 && fileCycle.paydayDay <= 31 &&
      typeof fileCycle.cycleStart === 'string' && fileCycle.cycleStart &&
      fileCycle.cycleStart < getCycleStart(todayKey(), fileCycle.paydayDay)
    );
    const savedAt = importedData.exportedAt ? new Date(importedData.exportedAt) : null;
    const savedText = savedAt && !Number.isNaN(savedAt.getTime()) ? ` (saved ${savedAt.toLocaleString()})` : '';
    const ok = window.confirm(
      'Replace the data on THIS device with the file?\n\n' +
      `File${savedText}: ${fileInfo.count} expenses, latest ${fileInfo.latest}\n` +
      `This device: ${deviceInfo.count} expenses, latest ${deviceInfo.latest}` +
      (fromEarlierCycle ? '\n\nNote: this backup is from an earlier pay cycle, so it will be archived (see Reports) and a new cycle will start.' : '')
    );
    if (!ok) return;

    const newIncome = importedData.income || income;
    if (importedData.income) {
      setIncome(newIncome);
    }

    if (importedData.categories) {
      const updatedCategories = importedData.categories.map((cat: any) => {
        const spent = cat.expenses ? cat.expenses.reduce((sum: number, exp: { amount: number }) => sum + exp.amount, 0) : 0;
        const planned = newIncome * (cat.allocation / 100);
        return { ...cat, spent, planned, budget: planned };
      });
      setCategories(updatedCategories);
    }

    if (importedData.goals) {
      setGoals(importedData.goals);
    }

    if (importedData.monthlyArchives) {
      setMonthlyArchives(importedData.monthlyArchives);
    }

    const pc = importedData.payCycle;
    setCarryOver(pc && typeof pc.carryOver === 'number' ? pc.carryOver : 0);
    if (pc && typeof pc.paydayDay === 'number' && pc.paydayDay >= 1 && pc.paydayDay <= 31) {
      setPaydayDay(pc.paydayDay);
      setCycleStart(typeof pc.cycleStart === 'string' ? pc.cycleStart : '');
      setCycleAnchor(typeof pc.cycleAnchor === 'string' ? pc.cycleAnchor : '');
    }

    if (importedData.incomes && Array.isArray(importedData.incomes)) {
      setIncomes(importedData.incomes);
    }

    // Backups from before the utang feature have no debts; in that case keep the ones on this device.
    if (Array.isArray(importedData.debts)) {
      setDebts(
        importedData.debts
          .filter((d: any) => d && typeof d.id === 'string' && typeof d.person === 'string' && typeof d.amount === 'number')
          .map((d: any) => ({ ...d, payments: Array.isArray(d.payments) ? d.payments : [] }))
      );
    }

    if (importedData.sources) {
      // Backups made before balances became "real money" need their spending taken off once.
      const spentBy: Record<string, number> = {};
      if (importedData.balanceModel !== 2) {
        (importedData.categories || []).forEach((cat: any) =>
          (cat.expenses || []).forEach((exp: any) => {
            if (exp.sourceId) spentBy[exp.sourceId] = (spentBy[exp.sourceId] || 0) + (Number(exp.amount) || 0);
          })
        );
      }
      const normalized = importedData.sources.map((s: any) => ({
        id: s.id,
        name: s.name,
        balance: (typeof s.balance === 'number' ? s.balance : 0) - (spentBy[s.id] || 0)
      }));
      setSources(normalized);
    } else {
      const sourceIds = new Set<string>();
      if (importedData.categories) {
        importedData.categories.forEach((cat: any) => {
          (cat.expenses || []).forEach((exp: any) => {
            if (exp.sourceId) sourceIds.add(exp.sourceId);
          });
        });
      }
      if (sourceIds.size > 0) {
        const derived = Array.from(sourceIds).map((id) => ({ id, name: `Source ${id.slice(-4)}`, balance: 0 }));
        setSources(derived);
      } else if (sources.length === 0) {
        setSources(prev => (prev && prev.length > 0 ? prev : INITIAL_SOURCES));
      }
    }

    const incomeCount = Array.isArray(importedData.incomes) ? importedData.incomes.length : 0;
    addToast({
      type: 'success',
      message:
        `Imported ${fileInfo.count} expenses${incomeCount ? ` and ${incomeCount} incomes` : ''}.` +
        (fromEarlierCycle ? ' This backup is from an earlier pay cycle, so it is being archived and a new cycle starts.' : ''),
    });
  };

  // ---- Utang (money other people owe you) ---------------------------------
  // Lending takes money out of a source; every payment back puts it into a source.
  // Debts are not part of the pay cycle, so they are never archived or reset.

  const debtPaid = (d: Debt) => d.payments.reduce((t, p) => t + p.amount, 0);

  const applyBalanceChanges = adjustBalances;

  const handleAddDebt = (input: { person: string; amount: number; date: string; sourceId: string; note?: string; dueDate?: string }): boolean => {
    const person = input.person.trim();
    if (!person) {
      addToast({ type: 'error', message: 'Enter who owes you.' });
      return false;
    }
    if (!(input.amount > 0)) {
      addToast({ type: 'error', message: 'Enter an amount above 0.' });
      return false;
    }
    const source = sources.find(s => s.id === input.sourceId);
    if (!source) {
      addToast({ type: 'error', message: 'Pick the source the money came from.' });
      return false;
    }
    if ((source.balance || 0) < input.amount) {
      const ok = window.confirm(
        `${source.name} only has ${formatRupiah(source.balance || 0)}. Lend ${formatRupiah(input.amount)} anyway? Its balance will go below zero.`
      );
      if (!ok) return false;
    }
    const debt: Debt = {
      id: `debt-${Date.now()}`,
      person,
      amount: input.amount,
      date: input.date,
      sourceId: input.sourceId,
      note: input.note && input.note.trim() ? input.note.trim() : undefined,
      dueDate: input.dueDate ? input.dueDate : undefined,
      payments: [],
    };
    setDebts(prev => [debt, ...prev]);
    applyBalanceChanges({ [input.sourceId]: -input.amount });
    addToast({ type: 'success', message: `Utang added: ${person} owes you ${formatRupiah(input.amount)}.` });
    return true;
  };

  const handleAddDebtPayment = (debtId: string, payment: { amount: number; date: string; sourceId: string }): boolean => {
    const debt = debts.find(d => d.id === debtId);
    if (!debt) return false;
    const remaining = debt.amount - debtPaid(debt);
    if (!(payment.amount > 0)) {
      addToast({ type: 'error', message: 'Enter an amount above 0.' });
      return false;
    }
    if (payment.amount > remaining + 0.005) {
      addToast({ type: 'error', message: `That is more than the ${formatRupiah(remaining)} still owed.` });
      return false;
    }
    if (!sources.some(s => s.id === payment.sourceId)) {
      addToast({ type: 'error', message: 'Pick the source the money went into.' });
      return false;
    }
    const newPayment: DebtPayment = { id: `pay-${Date.now()}`, amount: payment.amount, date: payment.date, sourceId: payment.sourceId };
    setDebts(prev => prev.map(d => (d.id === debtId ? { ...d, payments: [...d.payments, newPayment] } : d)));
    applyBalanceChanges({ [payment.sourceId]: payment.amount });
    const left = remaining - payment.amount;
    addToast({
      type: 'success',
      message: left <= 0.005 ? `${debt.person} has paid everything.` : `Payment recorded. ${formatRupiah(left)} is still owed.`,
    });
    return true;
  };

  const handleDeleteDebtPayment = (debtId: string, paymentId: string) => {
    const debt = debts.find(d => d.id === debtId);
    const payment = debt?.payments.find(p => p.id === paymentId);
    if (!debt || !payment) return;
    if (!window.confirm(`Remove this ${formatRupiah(payment.amount)} payment? The money will be taken out of that source's balance again.`)) return;
    setDebts(prev => prev.map(d => (d.id === debtId ? { ...d, payments: d.payments.filter(p => p.id !== paymentId) } : d)));
    applyBalanceChanges({ [payment.sourceId]: -payment.amount });
    addToast({ type: 'info', message: 'Payment removed.' });
  };

  const handleDeleteDebt = (debtId: string) => {
    const debt = debts.find(d => d.id === debtId);
    if (!debt) return;
    const fullyPaid = debtPaid(debt) >= debt.amount - 0.005;
    const message = fullyPaid
      ? `Remove ${debt.person}'s fully paid utang from the list? Your balances will not change.`
      : `Delete this utang for ${debt.person}? This undoes the loan: the money goes back to the source it came from, and any payments are taken out again.`;
    if (!window.confirm(message)) return;
    setDebts(prev => prev.filter(d => d.id !== debtId));
    if (!fullyPaid) {
      const deltas: Record<string, number> = {};
      deltas[debt.sourceId] = (deltas[debt.sourceId] || 0) + debt.amount;
      debt.payments.forEach(p => {
        deltas[p.sourceId] = (deltas[p.sourceId] || 0) - p.amount;
      });
      applyBalanceChanges(deltas);
    }
    addToast({ type: 'info', message: 'Utang removed.' });
  };

  return {
    // state
    theme, toggleTheme,
    currentView,
    income, categories, goals, sources, incomes, monthlyArchives,
    mobileMenuOpen, setMobileMenuOpen,
    isCategoryModalOpen, setCategoryModalOpen,
    editingCategory, viewingCategory, setViewingCategory,
    paydayDay, currentCycle, carryOver, cycleIncome,
    debts,
    settings, updateSettings, updateDashboardSection, resetSettings,
    pendingCycleStart, pendingCycleAnchor, lastResetAt, handleRestoreLastReset, handleCompleteNewCycle, handleSkipNewCycleDetails, handleCancelNewCycle,
    showOnboarding, closeOnboarding, openOnboarding,
    effectiveIncome, totalExpenses, totalSavings, totalSourceBalance,
    
    // handlers
    handleNavigation,
    handleAddExpense, handleEditExpense, handleDeleteExpense,
    handleAddSource, handleEditSource, handleDeleteSource, handleTransferSources,
    handleAddIncome, handleEditIncome, handleDeleteIncome,
    handleAddGoal, handleUpdateGoal, handleDeleteGoal,
    handleAddDebt, handleAddDebtPayment, handleDeleteDebtPayment, handleDeleteDebt,
    handleSetPayday, handleStartNextCycleNow,
    handleSaveCategory, handleDeleteCategory, handleOpenModal,
    handleAllocationChange, handleAutoAdjustAllocation, handleViewCategory,
    handleExportData, handleImportData,
    isCycleOutOfSync,
    handleSyncCycleToToday,
    handleResetCurrentCycleData,
    handleDeleteArchive,
  };
}
