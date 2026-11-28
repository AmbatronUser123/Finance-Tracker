import React, { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
import { XMarkIcon } from '../components/icons';

type ToastType = 'success' | 'error' | 'info';

interface ToastAction {
  text: string;
  onClick: () => void;
}

interface ToastMessage {
  id: number;
  message: string;
  type: ToastType;
  action?: ToastAction;
  duration?: number;
}

interface ToastContextType {
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};

interface ToastItemProps {
  toast: ToastMessage;
  onDismiss: (id: number) => void;
}

const ToastItem: React.FC<ToastItemProps> = ({ toast, onDismiss }) => {
  useEffect(() => {
    const duration = toast.duration ?? 5000;
    if (duration <= 0) return;

    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, duration);

    return () => window.clearTimeout(timer);
  }, [toast.id, toast.duration, onDismiss]);

  return (
    <div
      className={`toast-container pointer-events-auto flex flex-col w-full p-4 rounded-xl shadow-lg text-white border border-white/10 ${
        toast.type === 'success'
          ? 'bg-emerald-600'
          : toast.type === 'error'
          ? 'bg-red-600'
          : 'bg-sky-600'
      }`}
    >
      <div className="flex items-start justify-between gap-3 w-full">
        <p className="text-sm font-medium leading-snug">{toast.message}</p>
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          className="p-1 -m-1 rounded-lg hover:bg-white/20 transition-colors flex-shrink-0"
          aria-label="Close notification"
        >
          <XMarkIcon className="w-4 h-4" />
        </button>
      </div>
      {toast.action && (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => {
              toast.action?.onClick();
              onDismiss(toast.id);
            }}
            className="px-3 py-1 text-xs font-semibold bg-white/20 rounded-lg hover:bg-white/30 transition-colors"
          >
            {toast.action.text}
          </button>
        </div>
      )}
    </div>
  );
};

interface ToastProviderProps {
  children: ReactNode;
}

export const ToastProvider: React.FC<ToastProviderProps> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const removeToast = useCallback((id: number) => {
    setToasts(prevToasts => prevToasts.filter(toast => toast.id !== id));
  }, []);

  const addToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts(prevToasts => [...prevToasts, { id, ...toast }]);
  }, []);

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed top-4 left-1/2 -translate-x-1/2 z-50 pointer-events-none flex flex-col gap-2 w-[min(440px,calc(100vw-2rem))]"
      >
        {toasts.map(toast => (
          <ToastItem key={toast.id} toast={toast} onDismiss={removeToast} />
        ))}
      </div>
      <style>{`
        .toast-container {
          animation: toast-drop-in 0.25s cubic-bezier(0.16, 1, 0.3, 1);
        }
        @keyframes toast-drop-in {
          from {
            transform: translateY(-12px);
            opacity: 0;
          }
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }
      `}</style>
    </ToastContext.Provider>
  );
};