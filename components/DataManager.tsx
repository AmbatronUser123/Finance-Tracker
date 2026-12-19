import React from 'react';
import { FiUpload, FiDownload, FiCalendar, FiRotateCcw, FiFastForward } from 'react-icons/fi';
import Papa from 'papaparse';
import { useToast } from '../contexts/ToastContext';

interface DataManagerProps {
  onImport: (data: any) => void;
  onExport: (format: 'json' | 'pdf' | 'csv') => void;
  onResetCurrentMonth?: () => void;
  onResetCurrentCycleData?: () => void;
  onSyncCycleToToday?: () => void;
  isCycleOutOfSync?: boolean;
  lastResetAt?: string | null;
  onRestoreReset?: () => void;
}

const DataManager: React.FC<DataManagerProps> = ({
  onImport,
  onExport,
  onResetCurrentMonth,
  onResetCurrentCycleData,
  onSyncCycleToToday,
  isCycleOutOfSync = false,
  lastResetAt = null,
  onRestoreReset,
}) => {
  const { addToast } = useToast();

  const readJsonFile = (file: File) => {
    const reader = new FileReader();
    reader.onerror = () => addToast({ type: 'error', message: 'Could not read that file.' });
    reader.onload = (e) => {
      let data: any;
      try {
        data = JSON.parse(e.target?.result as string);
      } catch {
        addToast({ type: 'error', message: 'That JSON file could not be read. Is it a Finance Tracker backup?' });
        return;
      }
      if (!data || typeof data !== 'object' || !Array.isArray(data.categories)) {
        addToast({ type: 'error', message: 'This does not look like a Finance Tracker backup (no categories found).' });
        return;
      }
      try {
        onImport(data);
      } catch (error) {
        console.error('Import failed', error);
        addToast({ type: 'error', message: 'Import failed.' });
      }
    };
    reader.readAsText(file);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;

    const name = file.name.toLowerCase();
    const isJson = name.endsWith('.json') || file.type === 'application/json';
    const isCsv = name.endsWith('.csv') || file.type === 'text/csv';

    if (isJson) {
      readJsonFile(file);
    } else if (isCsv) {
      Papa.parse(file, {
        header: true,
        complete: (results) => {
          const categories = results.data.map((row: any) => ({
            name: row.Category,
            planned: parseFloat(row.Planned),
            spent: parseFloat(row.Spent),
            expenses: [],
          }));
          onImport({ categories });
        },
      });
    } else {
      addToast({ type: 'error', message: 'Unsupported file. Please choose a .json or .csv file.' });
    }
    input.value = '';
  };

  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-lg shadow-slate-200/50 dark:shadow-slate-900/30">
      <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-4">Data Management</h2>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Import Section */}
        <div className="space-y-4">
          <h3 className="font-bold text-lg text-slate-900 dark:text-slate-100">Import Data</h3>
          <div className="flex items-center justify-center w-full">
            <label htmlFor="dropzone-file" className="flex flex-col items-center justify-center w-full h-48 border-2 border-slate-300 dark:border-slate-600 border-dashed rounded-lg cursor-pointer bg-slate-50 dark:bg-slate-700/40 hover:bg-slate-100 dark:hover:bg-slate-700">
              <div className="flex flex-col items-center justify-center pt-5 pb-6">
                <FiUpload className="w-10 h-10 mb-3 text-slate-400 dark:text-slate-300" />
                <p className="mb-2 text-sm text-slate-600 dark:text-slate-200"><span className="font-semibold">Click to upload</span> or drag and drop</p>
                <p className="text-xs text-slate-500 dark:text-slate-300">JSON or CSV files</p>
              </div>
              <input id="dropzone-file" type="file" className="hidden" onChange={handleFileChange} accept=".json,.csv" />
            </label>
          </div>
        </div>

        {/* Export Section */}
        <div className="space-y-4">
          <h3 className="font-bold text-lg text-slate-900 dark:text-slate-100">Export Data</h3>
          <div className="flex flex-col space-y-3">
            <button
              onClick={() => onExport('json')}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 text-base font-semibold text-white bg-accent-600 rounded-lg shadow-sm hover:bg-accent-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-accent-500"
            >
              <FiDownload />
              Export as JSON
            </button>
            <button
              onClick={() => onExport('pdf')}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 text-base font-semibold text-white bg-red-600 rounded-lg shadow-sm hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500"
            >
              <FiDownload />
              Export as PDF
            </button>
            <button
              onClick={() => onExport('csv')}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 text-base font-semibold text-white bg-green-600 rounded-lg shadow-sm hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
            >
              <FiDownload />
              Export as CSV
            </button>
          </div>
        </div>

        {/* Cycle & Reset Section */}
        <div className="space-y-4">
          <h3 className="font-bold text-lg text-slate-900 dark:text-slate-100">Cycle & Reset</h3>
          <div className="flex flex-col space-y-3">
            {onSyncCycleToToday && (
              <div>
                <button
                  onClick={onSyncCycleToToday}
                  className={`flex items-center justify-center gap-2 w-full px-4 py-2.5 text-sm font-semibold text-white rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2 ${
                    isCycleOutOfSync
                      ? 'bg-sky-600 hover:bg-sky-700 focus:ring-sky-500 ring-2 ring-sky-400/50'
                      : 'bg-slate-600 hover:bg-slate-700 focus:ring-slate-500'
                  }`}
                >
                  <FiCalendar />
                  Sync Pay Cycle to Today
                </button>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {isCycleOutOfSync
                    ? 'A payday has passed but no new cycle was started. Click to move the cycle dates up to today without archiving or touching your data.'
                    : 'Aligns the active pay cycle dates with today without archiving.'}
                </p>
              </div>
            )}

            {onResetCurrentCycleData && (
              <div>
                <button
                  onClick={onResetCurrentCycleData}
                  className="flex items-center justify-center gap-2 w-full px-4 py-2.5 text-sm font-semibold text-white bg-rose-600 rounded-lg shadow-sm hover:bg-rose-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-rose-500"
                >
                  <FiRotateCcw />
                  Reset Current Cycle Data
                </button>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Clears expenses & income in this cycle. Nothing is archived, but you can undo it.
                </p>
              </div>
            )}

            {lastResetAt && onRestoreReset && (
              <div>
                <button
                  onClick={onRestoreReset}
                  className="flex items-center justify-center gap-2 w-full px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-slate-200 dark:bg-slate-700 rounded-lg shadow-sm hover:bg-slate-300 dark:hover:bg-slate-600 focus:outline-none focus:ring-2 focus:ring-accent-500"
                >
                  <FiRotateCcw />
                  Undo last reset
                </button>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Puts back the expenses and income removed on {new Date(lastResetAt).toLocaleString()}.
                </p>
              </div>
            )}

            <div>
              <button
                onClick={onResetCurrentMonth}
                disabled={!onResetCurrentMonth}
                className="flex items-center justify-center gap-2 w-full px-4 py-2.5 text-sm font-semibold text-white bg-amber-600 rounded-lg shadow-sm hover:bg-amber-700 disabled:bg-slate-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-amber-500"
              >
                <FiFastForward />
                Start Next Pay Cycle Now
              </button>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Archives this cycle into Reports and starts a new one. If your salary came before payday, the new cycle starts today and takes over that payday.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DataManager;