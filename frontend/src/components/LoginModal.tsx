import React, { useEffect, useState } from 'react';
import { Building2, Eye, EyeOff, Lock, Mail, Sparkles, User, X, Zap } from 'lucide-react';
import { DEMO_ACCOUNTS } from '../config/plans';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { useTheme } from '../context/ThemeContext';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const { signIn, signUp, signInDemo } = useAuth();
  const { t } = useI18n();
  const { isDark } = useTheme();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setPassword('');
    }
  }, [isOpen, mode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError(t('auth.errEmail'));
      return;
    }
    if (password.length < 6) {
      setError(t('auth.errPass'));
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setError(t('auth.errName'));
      return;
    }

    setSubmitting(true);
    try {
      const res =
        mode === 'signin'
          ? await signIn(trimmedEmail, password)
          : await signUp(name, trimmedEmail, password);
      if (!res.ok) {
        setError(res.errorKey ? t(res.errorKey) : t('auth.errCreds'));
        return;
      }
      if (onSuccess) {
        onSuccess();
      } else {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = (presetId: string) => {
    signInDemo(presetId);
    if (onSuccess) {
      onSuccess();
    } else {
      onClose();
    }
  };

  return (
    <div
      className="sdb-modal-backdrop animate-fade-up"
      onClick={onClose}
    >
      <div
        className="sdb-modal-panel relative max-w-md"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-sherlock-800 hover:bg-sherlock-100 dark:hover:text-white dark:hover:bg-[#192836] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="p-7 space-y-6">
          {/* Header */}
          <div className="text-center space-y-2.5">
            <img
              src={isDark ? '/logo-dark.png' : '/logo-light.png'}
              alt="Sherlock DB"
              className="h-7 w-auto mx-auto object-contain"
            />
            <div>
              <h2 className="text-lg font-bold text-sherlock-800 dark:text-white tracking-tight">
                {mode === 'signin' ? t('auth.titleIn') : t('auth.titleUp')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {mode === 'signin' ? t('auth.subtitleIn') : t('auth.subtitleUp')}
              </p>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 p-1 rounded-xl bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200/80 dark:border-[#223546]">
            <button
              type="button"
              onClick={() => setMode('signin')}
              className={`py-1.5 rounded-lg text-xs font-semibold transition-all ${
                mode === 'signin'
                  ? 'bg-white dark:bg-[#192A38] text-sherlock-800 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-sherlock-800 dark:hover:text-slate-200'
              }`}
            >
              {t('auth.signInTab')}
            </button>
            <button
              type="button"
              onClick={() => setMode('signup')}
              className={`py-1.5 rounded-lg text-xs font-semibold transition-all ${
                mode === 'signup'
                  ? 'bg-white dark:bg-[#192A38] text-sherlock-800 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-sherlock-800 dark:hover:text-slate-200'
              }`}
            >
              {t('auth.signUpTab')}
            </button>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            {mode === 'signup' && (
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-sherlock-700 dark:text-slate-300">
                  {t('auth.nameLabel')}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('auth.namePlaceholder')}
                    autoComplete="name"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] focus:border-sherlock-600 dark:focus:border-sherlock-400 text-sherlock-800 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none transition-colors"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-sherlock-700 dark:text-slate-300">
                {t('auth.emailLabel')}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('auth.emailPlaceholder')}
                  autoComplete="email"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] focus:border-sherlock-600 dark:focus:border-sherlock-400 text-sherlock-800 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none transition-colors"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-sherlock-700 dark:text-slate-300">
                {t('auth.passwordLabel')}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('auth.passwordPlaceholder')}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  className="w-full pl-9 pr-9 py-2.5 rounded-xl text-xs bg-sherlock-50 dark:bg-sherlock-950 border border-sherlock-200 dark:border-[#243748] focus:border-sherlock-600 dark:focus:border-sherlock-400 text-sherlock-800 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-sherlock-700 dark:hover:text-slate-200"
                  aria-label="Toggle password visibility"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-500/40 px-3 py-2 text-[11.5px] font-medium text-rose-700 dark:text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl text-xs font-semibold bg-sherlock-800 hover:bg-sherlock-700 dark:bg-[#2F75A3] dark:hover:bg-[#3A86B7] text-white shadow-corp-md disabled:opacity-50 transition-all"
            >
              {mode === 'signin' ? t('auth.submitIn') : t('auth.submitUp')}
            </button>
          </form>

          {/* Divider */}
          <div className="flex items-center gap-3 text-[11px] text-slate-400 dark:text-slate-500">
            <span className="h-px flex-1 bg-sherlock-200 dark:bg-[#213343]" />
            <span>{t('auth.or')}</span>
            <span className="h-px flex-1 bg-sherlock-200 dark:bg-[#213343]" />
          </div>

          {/* Quick Demo Accounts by Subscription Tier */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-center text-slate-500 dark:text-slate-400">
              {t('auth.demoTierLabel')}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {DEMO_ACCOUNTS.map((preset) => {
                const Icon =
                  preset.plan === 'enterprise'
                    ? Building2
                    : preset.plan === 'pro'
                    ? Sparkles
                    : Zap;
                const accentCls =
                  preset.plan === 'enterprise'
                    ? 'text-amber-600 dark:text-amber-300'
                    : preset.plan === 'pro'
                    ? 'text-sky-600 dark:text-sky-300'
                    : 'text-emerald-600 dark:text-emerald-300';
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleDemo(preset.id)}
                    className="flex flex-col items-center gap-1 py-2.5 px-2 rounded-xl text-[11px] font-semibold bg-sherlock-50 hover:bg-sherlock-100 text-sherlock-800 border border-sherlock-200 dark:bg-[#172531] dark:hover:bg-[#1E303F] dark:text-slate-100 dark:border-[#2A3F52] transition-colors"
                    title={preset.email}
                  >
                    <Icon className={`w-3.5 h-3.5 ${accentCls}`} />
                    <span>{preset.roleLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-center text-[10.5px] text-slate-400 dark:text-slate-500">
            {t('auth.localNote')}
          </p>
        </div>
      </div>
    </div>
  );
};
