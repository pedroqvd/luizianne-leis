'use client';

import { useState, useTransition } from 'react';
import Image from 'next/image';
import { submitReceptionCheckinAction } from '@/app/(app)/actions/presenca';
import { CheckCircle2, Loader2, Plus, Trash2, KeyRound, UserCheck } from 'lucide-react';

interface VisitorRow {
  uid: string;
  attendee_name: string;
  organization_name: string;
  role_title: string;
  phone: string;
  locality_raw: string;
  social_handle: string;
}

function newVisitor(): VisitorRow {
  return {
    uid: Math.random().toString(36).slice(2, 9),
    attendee_name: '',
    organization_name: '',
    role_title: '',
    phone: '',
    locality_raw: '',
    social_handle: '',
  };
}

export default function RecepcaoCheckinPage() {
  const [pin, setPin] = useState('');
  const [location, setLocation] = useState<'brasilia' | 'fortaleza'>('brasilia');
  const [pauta, setPauta] = useState('');
  const [visitors, setVisitors] = useState<VisitorRow[]>([newVisitor()]);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  function patchVisitor(uid: string, patch: Partial<VisitorRow>) {
    setVisitors((vs) => vs.map((v) => (v.uid === uid ? { ...v, ...patch } : v)));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    startTransition(async () => {
      try {
        await submitReceptionCheckinAction({
          pin,
          location,
          pauta: pauta || undefined,
          attendees: visitors,
        });
        setDone(true);
      } catch (err: any) {
        setError(err.message ?? 'Erro ao registrar presença.');
      }
    });
  }

  function resetForNextVisitor() {
    setDone(false);
    setPauta('');
    setVisitors([newVisitor()]);
    setError('');
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg animate-fade-in-up">
        <div className="text-center mb-5">
          <Image
            src="/logo-topbar.png"
            alt="Senadora Luizianne Lins"
            width={804}
            height={160}
            className="h-11 sm:h-12 w-auto object-contain mx-auto"
            priority
          />
        </div>

        <div className="card-surface overflow-hidden shadow-card-hover">
          <div className="h-1 w-full bg-brand-600" />

          {done ? (
            <div className="p-7 text-center space-y-4">
              <CheckCircle2 className="w-11 h-11 text-emerald-600 mx-auto" />
              <h1 className="text-lg font-bold text-slate-900">Presença registrada!</h1>
              <p className="text-xs text-slate-500">
                Nossa assessoria já foi avisada da sua chegada. Aguarde um instante na recepção.
              </p>
              <button
                type="button"
                onClick={resetForNextVisitor}
                className="btn-primary text-xs w-full justify-center"
              >
                Novo Registro
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
                <h1 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-brand-600" />
                  Recepção do Gabinete
                </h1>
                <div className="inline-flex rounded-lg border border-[#E2E8F0] p-0.5 bg-[#FAFAFA]">
                  {(['brasilia', 'fortaleza'] as const).map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => setLocation(loc)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                        location === loc ? 'bg-brand-600 text-white' : 'text-slate-600'
                      }`}
                    >
                      {loc === 'brasilia' ? 'Brasília' : 'Fortaleza'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    <KeyRound className="w-3 h-3 inline mr-1 text-slate-400" />
                    PIN da Recepção *
                  </label>
                  <input
                    inputMode="numeric"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="Código na mesa"
                    required
                    className="input text-xs font-mono tracking-widest"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Assunto / Pauta (opcional)
                  </label>
                  <input
                    value={pauta}
                    onChange={(e) => setPauta(e.target.value)}
                    placeholder="Ex: Reunião institucional, ofício, projeto…"
                    className="input text-xs"
                  />
                </div>
              </div>

              <div className="space-y-3">
                {visitors.map((v, idx) => (
                  <div
                    key={v.uid}
                    className="p-3 rounded-xl border border-[#E2E8F0] bg-[#FAFAFA] space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-500">
                        Visitante {visitors.length > 1 ? `#${idx + 1}` : ''}
                      </span>
                      {visitors.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setVisitors((vs) => vs.filter((x) => x.uid !== v.uid))
                          }
                          className="text-slate-400 hover:text-brand-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <input
                      value={v.attendee_name}
                      onChange={(e) => patchVisitor(v.uid, { attendee_name: e.target.value })}
                      placeholder="Nome completo *"
                      required={idx === 0}
                      className="input text-xs"
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={v.organization_name}
                        onChange={(e) =>
                          patchVisitor(v.uid, { organization_name: e.target.value })
                        }
                        placeholder="Órgão / Entidade"
                        className="input text-xs"
                      />
                      <input
                        value={v.role_title}
                        onChange={(e) => patchVisitor(v.uid, { role_title: e.target.value })}
                        placeholder="Cargo / Função"
                        className="input text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <input
                        value={v.phone}
                        onChange={(e) => patchVisitor(v.uid, { phone: e.target.value })}
                        placeholder="WhatsApp (DDD)"
                        className="input text-xs"
                      />
                      <input
                        value={v.locality_raw}
                        onChange={(e) => patchVisitor(v.uid, { locality_raw: e.target.value })}
                        placeholder="Município / UF"
                        className="input text-xs"
                      />
                      <input
                        value={v.social_handle}
                        onChange={(e) => patchVisitor(v.uid, { social_handle: e.target.value })}
                        placeholder="@instagram"
                        className="input text-xs"
                      />
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => setVisitors((vs) => [...vs, newVisitor()])}
                  className="btn-secondary w-full justify-center text-xs py-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> + Adicionar Acompanhante na Comitiva
                </button>
              </div>

              {error && (
                <div className="text-xs text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={pending}
                className="btn-primary w-full justify-center text-xs h-10"
              >
                {pending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Registrando…
                  </>
                ) : (
                  'Confirmar Chegada na Recepção'
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
