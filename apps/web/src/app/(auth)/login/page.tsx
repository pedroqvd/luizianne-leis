'use client';

import { useState } from 'react';
import Image from 'next/image';
import { createClient } from '@/lib/supabase/client';
import { setupUser } from '@/app/auth/actions';
import { Mail, Lock, Loader2, Eye, EyeOff, ShieldCheck } from 'lucide-react';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const supabase = createClient();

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

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm animate-fade-in-up">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center bg-white border border-[#E2E8F0] rounded-xl px-5 py-3 shadow-card mb-3">
            <Image
              src="/LOGO-LUIZIANNE-03.png"
              alt="Senadora Luizianne Lins"
              width={200}
              height={40}
              className="h-9 w-auto object-contain"
              priority
            />
          </div>
          <h1 className="text-base font-semibold text-slate-900 tracking-tight">
            Senadora Luizianne Lins
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Plataforma Interna do Gabinete · Ceará
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-card p-6 sm:p-7">
          <h2 className="text-sm font-semibold text-slate-900 mb-5">
            Entrar no sistema interno
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                E-mail institucional
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nome@gabinete.leg.br"
                  required
                  className="input pl-9"
                />
              </div>
            </div>
            <div>
              <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                Senha
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  id="login-password"
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="input pl-9 pr-9"
                />
                <button
                  type="button"
                  id="login-toggle-password"
                  onClick={() => setShowPw(!showPw)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            {error && (
              <p className="text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}
            <button
              id="login-submit-btn"
              type="submit"
              disabled={loading}
              className="btn-primary w-full"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Autenticando…
                </>
              ) : (
                'Entrar'
              )}
            </button>
          </form>
        </div>

        <div className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
          <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
          <span>Sistema 100% interno · Acesso exclusivo da equipe autorizada</span>
        </div>
      </div>
    </div>
  );
}
