'use client';

import { useState } from 'react';
import Image from 'next/image';
import { createClient } from '@/lib/supabase/client';
import { setupUser } from '@/app/auth/actions';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import {
  Mail,
  Lock,
  Loader2,
  Eye,
  EyeOff,
  ShieldCheck,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
} from 'lucide-react';

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'recovery'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [recoverySent, setRecoverySent] = useState(false);

  const supabase = createClient();

  function checkCapsLock(e: React.KeyboardEvent<HTMLInputElement>) {
    if (typeof e.getModifierState === 'function') {
      setCapsLock(e.getModifierState('CapsLock'));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setLoading(true);
    setError('');

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      setLoading(false);
      setError('Credenciais inválidas. Verifique seu e-mail e senha.');
    } else {
      await setupUser().catch(() => undefined);
      window.location.href = '/';
    }
  }

  async function handleRecovery(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    setError('');

    const redirectTo =
      typeof window !== 'undefined'
        ? `${window.location.origin}/auth/callback?type=recovery`
        : undefined;

    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo,
    });

    setLoading(false);
    if (error) {
      setError('Não foi possível enviar o link. Verifique o e-mail informado.');
    } else {
      setRecoverySent(true);
    }
  }

  return (
    <div className="relative min-h-screen bg-[#FAFAFA] flex flex-col justify-between p-4 sm:p-6">
      {/* Barra superior discreta com alternador de tema */}
      <div className="w-full max-w-[1440px] mx-auto flex items-center justify-end">
        <ThemeToggle />
      </div>

      {/* Bloco central */}
      <div className="w-full max-w-[400px] mx-auto my-auto py-6 animate-fade-in-up">
        {/* Marca no topo — logo ampla sem caixa apertada */}
        <div className="text-center mb-6">
          <Image
            src="/logo-topbar.png"
            alt="Senadora Luizianne Lins"
            width={804}
            height={160}
            className="h-12 sm:h-14 w-auto object-contain mx-auto"
            priority
          />
          <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white border border-[#E2E8F0] shadow-card text-[11px] font-medium text-slate-600">
            <span className="w-1.5 h-1.5 rounded-full bg-brand-600" />
            Plataforma Interna do Gabinete · CE · REDE
          </div>
        </div>

        {/* Cartão principal */}
        <div className="card-surface overflow-hidden shadow-card-hover">
          <div className="h-1 w-full bg-brand-600" />

          {mode === 'login' ? (
            <>
              <div className="px-6 pt-6 pb-2 sm:px-7 sm:pt-7">
                <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                  Acesso ao Gabinete
                  <span className="sr-only"> — Senadora Luizianne Lins</span>
                </h1>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Entre com suas credenciais para acessar o painel, território, demandas e emendas.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="px-6 pb-6 pt-4 sm:px-7 sm:pb-7 space-y-4">
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      autoFocus
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nome@gabinete.leg.br"
                      required
                      className="input pl-9 h-10"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Senha
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('recovery');
                        setError('');
                        setRecoverySent(false);
                      }}
                      className="text-[11px] font-medium text-slate-500 hover:text-brand-600 transition-colors"
                    >
                      Esqueceu a senha?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                    <input
                      id="login-password"
                      type={showPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyUp={checkCapsLock}
                      onKeyDown={checkCapsLock}
                      placeholder="••••••••"
                      required
                      className="input pl-9 pr-9 h-10"
                    />
                    <button
                      type="button"
                      id="login-toggle-password"
                      onClick={() => setShowPw(!showPw)}
                      aria-label={showPw ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors"
                    >
                      {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {capsLock && (
                    <p className="text-[11px] text-amber-600 mt-1 font-medium">
                      Caps Lock está ativado
                    </p>
                  )}
                </div>

                {error && (
                  <div className="text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2.5">
                    {error}
                  </div>
                )}

                <button
                  id="login-submit-btn"
                  type="submit"
                  disabled={loading}
                  className="btn-primary w-full h-10 justify-center"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Autenticando…
                    </>
                  ) : (
                    <>
                      Entrar na plataforma
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </>
          ) : (
            <div className="px-6 py-6 sm:px-7 sm:py-7">
              <div className="flex items-center gap-2 mb-1">
                <KeyRound className="w-4 h-4 text-brand-600" />
                <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                  Recuperar senha
                </h1>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed mb-5">
                Informe seu e-mail cadastrado. Enviaremos um link seguro para você definir uma nova senha.
              </p>

              {recoverySent ? (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Link enviado com sucesso</p>
                      <p className="mt-0.5 text-emerald-700">
                        Verifique a caixa de entrada de <strong>{email}</strong> e clique no link para redefinir sua senha.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setRecoverySent(false);
                      setError('');
                    }}
                    className="btn-secondary w-full h-10 justify-center"
                  >
                    <ArrowLeft className="w-4 h-4" /> Voltar ao login
                  </button>
                </div>
              ) : (
                <form onSubmit={handleRecovery} className="space-y-4">
                  <div>
                    <label
                      htmlFor="recovery-email"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      E-mail cadastrado
                    </label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                      <input
                        id="recovery-email"
                        type="email"
                        autoComplete="email"
                        autoFocus
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="nome@gabinete.leg.br"
                        required
                        className="input pl-9 h-10"
                      />
                    </div>
                  </div>

                  {error && (
                    <div className="text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2.5">
                      {error}
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    <button
                      type="submit"
                      disabled={loading}
                      className="btn-primary w-full h-10 justify-center"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" /> Enviando link…
                        </>
                      ) : (
                        'Enviar link de redefinição'
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError('');
                      }}
                      className="btn-secondary w-full h-10 justify-center"
                    >
                      <ArrowLeft className="w-4 h-4" /> Voltar ao login
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Rodapé institucional do cartão */}
          <div className="px-6 py-3 bg-[#FAFAFA] border-t border-[#E2E8F0] flex items-center justify-between text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              Sistema 100% interno
            </span>
            <span className="text-slate-400 font-medium">Acesso restrito</span>
          </div>
        </div>
      </div>

      {/* Rodapé inferior discreto */}
      <p className="text-center text-[11px] text-slate-400">
        Gabinete da Senadora Luizianne Lins · Uso exclusivo da equipe autorizada
      </p>
    </div>
  );
}
