import React, { useMemo } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { CategoryWithBudget } from '../types';
import { ChartPieIcon, PlusIcon, PencilIcon, TrashIcon } from './icons';
import { TAILWIND_COLORS } from '../constants';
import { formatMoney } from '../src/utils/currency';

interface CategoryManagerProps {
  categories: CategoryWithBudget[];
  onAllocationChange: (categoryId: string, newAllocation: number) => void;
  totalAllocation: number;
  onOpenModal: (category: CategoryWithBudget | null) => void;
  onDeleteCategory: (categoryId: string) => void;
  onAutoAdjustAllocation: () => void;
  onViewCategory: (category: CategoryWithBudget) => void;
}

const CategoryManager: React.FC<CategoryManagerProps> = ({
  categories,
  onAllocationChange,
  totalAllocation,
  onOpenModal,
  onDeleteCategory,
  onAutoAdjustAllocation,
  onViewCategory
}) => {
  const isInvalid = totalAllocation !== 100;
  const remainingAllocation = 100 - totalAllocation;

  const chartData = useMemo(() => {
    return categories
      .filter(cat => cat.allocation > 0)
      .map(cat => ({
        name: cat.name,
        value: cat.allocation,
        planned: cat.planned || 0,
        color: cat.color
      }));
  }, [categories]);

  const totals = useMemo(() => {
    const spent = categories.reduce((s, c) => s + (c.spent || 0), 0);
    const planned = categories.reduce((s, c) => s + (c.planned || 0), 0);
    return { spent, planned };
  }, [categories]);

  const renderPieLabel = (props: any) => {
    const { cx, cy, midAngle, innerRadius, outerRadius, percent } = props;
    if (!percent || percent < 0.06) return null;
    const radius = innerRadius + (outerRadius - innerRadius) * 0.55;
    const x = cx + radius * Math.cos(-midAngle * (Math.PI / 180));
    const y = cy + radius * Math.sin(-midAngle * (Math.PI / 180));
    return (
      <text
        x={x}
        y={y}
        fill="#ffffff"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={11}
        fontWeight={700}
      >
        {`${(percent * 100).toFixed(0)}%`}
      </text>
    );
  };

  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-lg shadow-slate-200/50 dark:shadow-slate-900/30 flex flex-col">
      {/* Header */}
      <div className="flex flex-wrap justify-between items-start sm:items-center gap-3 mb-5">
        <div>
          <h2 className="flex items-center gap-2.5 text-xl font-bold text-slate-800 dark:text-slate-100">
            <ChartPieIcon className="w-6 h-6 text-accent-500" />
            Category Allocations
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Max budget dihitung otomatis dari persentase alokasi terhadap total income siklus ini.
          </p>
        </div>
        <button
          onClick={() => onOpenModal(null)}
          className="flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-white bg-accent-600 rounded-lg shadow-sm hover:bg-accent-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-white dark:focus:ring-offset-slate-800 focus:ring-accent-500"
        >
          <PlusIcon className="w-4 h-4" />
          <span>Add Category</span>
        </button>
      </div>

      {/* Main Content Grid */}
      <div className="grid gap-6 lg:grid-cols-[minmax(280px,340px)_1fr] items-stretch">
        {/* Left Column: Donut Chart + Breakdown Card */}
        <div className="flex flex-col justify-between rounded-xl bg-slate-50 dark:bg-slate-700/30 border border-slate-200/80 dark:border-slate-700 p-4 text-slate-600 dark:text-slate-300 min-w-0">
          <div>
            <div className="relative w-full h-[230px]">
              {chartData.length > 0 ? (
                <>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={chartData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius="54%"
                        outerRadius="86%"
                        paddingAngle={2}
                        label={renderPieLabel}
                        labelLine={false}
                      >
                        {chartData.map((entry, index) => (
                          <Cell
                            key={`cell-${index}`}
                            fill={TAILWIND_COLORS[entry.color] || TAILWIND_COLORS.slate}
                            className="focus:outline-none"
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value, name) => [`${value}%`, name]}
                        contentStyle={{
                          backgroundColor: 'var(--chart-tooltip-bg)',
                          backdropFilter: 'blur(4px)',
                          border: '1px solid var(--chart-tooltip-border)',
                          borderRadius: '0.75rem',
                          color: 'var(--chart-tooltip-text)',
                        }}
                        labelStyle={{ color: 'var(--chart-tooltip-muted)' }}
                        itemStyle={{ color: 'var(--chart-tooltip-text)' }}
                        cursor={{ fill: 'var(--chart-tooltip-cursor)' }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className={`text-2xl font-bold tabular-nums ${isInvalid ? 'text-red-500' : 'text-slate-800 dark:text-slate-100'}`}>
                      {totalAllocation}%
                    </span>
                    <span className="text-[11px] uppercase tracking-wider text-slate-400">
                      Allocated
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-center h-full text-sm text-slate-400">
                  <p>Add a category to see allocation breakdown.</p>
                </div>
              )}
            </div>

            {chartData.length > 0 && (
              <ul className="mt-3 space-y-2 border-t border-slate-200/70 dark:border-slate-600/50 pt-3">
                {chartData.map(d => (
                  <li key={d.name} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ background: TAILWIND_COLORS[d.color] || TAILWIND_COLORS.slate }}
                      />
                      <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                        {d.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0 tabular-nums">
                      <span className="text-slate-400">{formatMoney(d.planned)}</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-200 w-9 text-right">
                        {d.value}%
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Bottom Summary Strip inside Left Panel */}
          <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-600/50 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              {remainingAllocation === 0
                ? 'Budget fully allocated'
                : remainingAllocation > 0
                ? 'Unallocated buffer'
                : 'Over-allocated'}
            </span>
            <span
              className={`font-semibold tabular-nums ${
                remainingAllocation === 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {remainingAllocation === 0
                ? '100% Ready'
                : `${remainingAllocation > 0 ? `+${remainingAllocation}` : remainingAllocation}%`}
            </span>
          </div>
        </div>

        {/* Right Column: Category Cards Grid */}
        {categories.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 content-start min-w-0">
            {categories.map(cat => {
              const spentRatio = cat.planned > 0 ? Math.min((cat.spent / cat.planned) * 100, 100) : 0;
              const isOverBudget = cat.planned > 0 && (cat.spent || 0) > cat.planned;

              return (
                <div
                  key={cat.id}
                  className="flex flex-col justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-700/40 border border-slate-200/70 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
                >
                  {/* Card Top Row */}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onViewCategory(cat)}
                      className="flex items-center gap-2 min-w-0 text-left group"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ background: TAILWIND_COLORS[cat.color] || TAILWIND_COLORS.slate }}
                      />
                      <span className="text-slate-800 dark:text-slate-100 truncate text-sm font-semibold group-hover:text-accent-600 dark:group-hover:text-accent-300">
                        {cat.name}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenModal(cat)}
                        aria-label={`Edit ${cat.name}`}
                        className="p-1.5 text-slate-500 hover:text-accent-600 dark:text-slate-300 dark:hover:text-accent-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md border border-slate-200 dark:border-slate-600"
                      >
                        <PencilIcon className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCategory(cat.id)}
                        aria-label={`Delete ${cat.name}`}
                        className="p-1.5 text-slate-500 hover:text-red-600 dark:text-slate-300 dark:hover:text-red-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md border border-slate-200 dark:border-slate-600"
                      >
                        <TrashIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Progress & Amounts */}
                  <div>
                    <div className="flex justify-between text-xs text-slate-500 dark:text-slate-300 mb-1.5 tabular-nums">
                      <span className={isOverBudget ? 'text-red-500 font-semibold' : ''}>
                        {formatMoney(cat.spent || 0)}
                      </span>
                      <span>Max {formatMoney(cat.planned || 0)}</span>
                    </div>
                    <div className="w-full bg-slate-200 dark:bg-slate-600 rounded-full h-2 overflow-hidden">
                      <div
                        className={`h-2 rounded-full transition-all ${
                          isOverBudget ? 'bg-red-500' : 'bg-accent-600'
                        }`}
                        style={{ width: `${spentRatio}%` }}
                      />
                    </div>
                  </div>

                  {/* Allocation Input Row */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <label
                      htmlFor={`alloc-${cat.id}`}
                      className="text-xs font-medium text-slate-500 dark:text-slate-400"
                    >
                      Allocation
                    </label>
                    <div className="relative w-24">
                      <input
                        id={`alloc-${cat.id}`}
                        type="number"
                        min={0}
                        max={100}
                        value={cat.allocation}
                        onChange={(e) => onAllocationChange(cat.id, Number(e.target.value))}
                        className="w-full pr-6 pl-2 py-1 text-sm text-right font-semibold tabular-nums text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none"
                      />
                      <span className="absolute inset-y-0 right-0 flex items-center pr-2 text-xs text-slate-400">
                        %
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-3">
              Belum ada kategori anggaran. Tambahkan kategori pertama untuk mulai membagi alokasi.
            </p>
            <button
              type="button"
              onClick={() => onOpenModal(null)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-white bg-accent-600 rounded-lg hover:bg-accent-700"
            >
              <PlusIcon className="w-4 h-4" />
              Create Category
            </button>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-700">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <div className="font-bold text-lg">
              <span className="text-slate-900 dark:text-slate-100">Total Allocation: </span>
              <span className={isInvalid ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}>
                {totalAllocation}%
              </span>
            </div>
            {isInvalid && (
              <p className="text-xs text-red-500 mt-0.5">
                Total allocation must be exactly 100%
              </p>
            )}
          </div>
          <div className="text-sm text-slate-500 dark:text-slate-300 tabular-nums">
            {`Spent ${formatMoney(totals.spent)} of ${formatMoney(totals.planned)} planned`}
          </div>
          <button
            onClick={onAutoAdjustAllocation}
            disabled={categories.length === 0}
            className={`px-4 py-2 text-sm font-semibold text-white rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2 ${
              isInvalid
                ? 'bg-accent-600 hover:bg-accent-700 focus:ring-accent-500'
                : 'bg-emerald-600 hover:bg-emerald-700 focus:ring-emerald-500'
            } ${categories.length === 0 ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            {isInvalid ? 'Perbaiki Otomatis' : 'Equalize Allocations'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CategoryManager;