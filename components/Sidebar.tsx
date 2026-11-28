import React from 'react';
import { FiX, FiMenu } from 'react-icons/fi';
import {
  LuLayoutDashboard,
  LuReceiptText,
  LuBanknote,
  LuWallet,
  LuHandCoins,
  LuSettings,
  LuTags,
  LuTarget,
  LuChartPie,
  LuDatabase,
} from 'react-icons/lu';
import { formatRupiah } from '../src/utils/currency';

export const navItems = [
  { id: 'dashboard', label: 'Dashboard', icon: <LuLayoutDashboard size={20} /> },
  { id: 'expenses', label: 'Expenses', icon: <LuReceiptText size={20} /> },
  { id: 'income', label: 'Income', icon: <LuBanknote size={20} /> },
  { id: 'sources', label: 'Sources', icon: <LuWallet size={20} /> },
  { id: 'utang', label: 'Utang', icon: <LuHandCoins size={20} /> },
  { id: 'categories', label: 'Categories', icon: <LuTags size={20} /> },
  { id: 'goals', label: 'Goals', icon: <LuTarget size={20} /> },
  { id: 'reports', label: 'Reports', icon: <LuChartPie size={20} /> },
  { id: 'data', label: 'Data', icon: <LuDatabase size={20} /> },
  { id: 'settings', label: 'Settings', icon: <LuSettings size={20} /> },
];

interface SidebarProps {
  currentView: string;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  onNavigate: (view: string) => void;
  effectiveIncome: number;
  totalExpenses: number;
  totalSavings: number;
  totalSourceBalance: number;
}

const Sidebar: React.FC<SidebarProps> = ({
  currentView,
  mobileMenuOpen,
  onToggleMobileMenu,
  onNavigate,
  effectiveIncome,
  totalExpenses,
  totalSavings,
  totalSourceBalance,
}) => {
  return (
    <>
      {/* Mobile menu button */}
      <button
        onClick={onToggleMobileMenu}
        aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
        className="md:hidden fixed bottom-4 right-4 z-50 p-3 bg-accent-600 text-white rounded-full shadow-lg"
      >
        {mobileMenuOpen ? <FiX size={24} /> : <FiMenu size={24} />}
      </button>

      {/* Sidebar */}
      <div
        className={`${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'} 
        md:translate-x-0 fixed inset-y-0 left-0 w-64 bg-white dark:bg-slate-800 shadow-lg transform transition-transform duration-200 ease-in-out z-40`}
      >
        <div className="flex flex-col h-full">
          <div className="p-4 border-b border-slate-200 dark:border-slate-700">
            <h1 className="text-xl font-bold text-gray-800 dark:text-slate-100">Finance Tracker</h1>
          </div>
          <nav className="flex-1 overflow-y-auto p-4 space-y-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center px-4 py-2 rounded-lg transition-colors ${
                  currentView === item.id
                    ? 'bg-accent-100 text-accent-700 dark:bg-accent-900/30 dark:text-accent-200'
                    : 'text-gray-700 hover:bg-gray-100 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span className="mr-3">{item.icon}</span>
                {item.label}
              </button>
            ))}
          </nav>
          <div className="p-4 border-t border-slate-200 dark:border-slate-700 space-y-1 text-sm tabular-nums text-gray-600 dark:text-slate-300">
            <div className="flex justify-between gap-2">
              <span>Income</span>
              <span>{formatRupiah(effectiveIncome)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Expenses</span>
              <span>{formatRupiah(totalExpenses)}</span>
            </div>
            <div className="flex justify-between gap-2 font-medium text-slate-900 dark:text-slate-100">
              <span>Unspent this cycle</span>
              <span className={totalSavings < 0 ? 'text-amber-600 dark:text-amber-400' : ''}>
                {formatRupiah(totalSavings)}
              </span>
            </div>
            <div className="pt-2 mt-2 border-t border-slate-200/70 dark:border-slate-700/70 flex justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Total in wallets</span>
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {formatRupiah(totalSourceBalance)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default Sidebar;