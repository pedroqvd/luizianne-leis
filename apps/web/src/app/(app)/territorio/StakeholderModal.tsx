'use client';

import { useState, useTransition } from 'react';
import { saveStakeholderAction } from '@/app/(app)/actions/territorio';
import { X, Loader2 } from 'lucide-react';

const TYPES = [
  { value: 'prefeitura', label: 'Prefeitura (Bloco A)' },
  { value: 'instituicao_publica', label: 'Instituição pública (Bloco B)' },
  { value: 'osc_movimento', label: 'OSC / Movimento (Bloco B)' },
  { value: 'lideranca', label: 'Liderança (Bloco B)' },
];

const REL = [
  { value: 'aliado_prioritario', label: 'Aliado prioritário' },
  { value: 'base_elmano_luizianne', label: 'Base aliada' },
  { value: 'parceiro_estrategico', label: 'Parceiro estratégico' },
  { value: 'parceiro_institucional', label: 'Parceiro institucional' },
  { value: 'em_articulacao', label: 'Em articulação' },
  { value: 'institucional', label: 'Institucional' },
  { value: 'oposicao', label: 'Oposição' },
];

export function StakeholderModal({
  initial,
  defaultIbge,
  defaultType,
  municipalities,
  onClose,
  onSaved,
}: {
  initial?: any | null;
  defaultIbge?: string;
  defaultType?: string;
  municipalities: Array<{ ibge_code: string; name: string }>;
  onClose: () => void;
  onSaved: (row: any) => void;
}) {
  const [f, setF] = useState({
    type: initial?.type ?? defaultType ?? 'instituicao_publica',
    sub_type: initial?.sub_type ?? '',
    name: initial?.name ?? '',
    short_name: initial?.short_name ?? '',
    leader_name: initial?.leader_name ?? '',
    leader_role: initial?.leader_role ?? '',
    party: initial?.party ?? '',
    relationship_status: initial?.relationship_status ?? 'parceiro_institucional',
    municipality_ibge: initial?.municipality_ibge ?? defaultIbge ?? '',
    phone: initial?.phone ?? '',
    email: initial?.email ?? '',
    public_notes: initial?.public_notes ?? '',
    confidential_notes: initial?.confidential_notes ?? '',
  });
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<any>) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    startTransition(async () => {
      try {
        const row = await saveStakeholderAction({
          id: initial?.id,
          ...(f as any),
        });
        onSaved(row);
      } catch (err: any) {
        setError(err?.message ?? 'Erro ao salvar.');
      }
    });
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="card-surface shadow-popover w-full max-w-xl max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E2E8F0]">
          <h2 className="text-sm font-semibold text-slate-900">
            {initial ? 'Editar' : 'Nova instituição / liderança'}
          </h2>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-3 overflow-y-auto text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tipo</label>
              <select value={f.type} onChange={set('type')} className="input w-full text-xs">
                {TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Município</label>
              <select value={f.municipality_ibge} onChange={set('municipality_ibge')} className="input w-full text-xs">
                <option value="">Estadual / sem município</option>
                {municipalities.map((m) => (
                  <option key={m.ibge_code} value={m.ibge_code}>{m.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nome *</label>
              <input value={f.name} onChange={set('name')} required className="input w-full text-xs" placeholder="Ex: Hospital Regional do Cariri" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nome curto</label>
              <input value={f.short_name} onChange={set('short_name')} className="input w-full text-xs" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Liderança / dirigente</label>
              <input value={f.leader_name} onChange={set('leader_name')} className="input w-full text-xs" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Cargo</label>
              <input value={f.leader_role} onChange={set('leader_role')} className="input w-full text-xs" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Partido</label>
              <input value={f.party} onChange={set('party')} className="input w-full text-xs" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Relacionamento</label>
              <select value={f.relationship_status} onChange={set('relationship_status')} className="input w-full text-xs">
                {REL.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">WhatsApp / Tel</label>
              <input value={f.phone} onChange={set('phone')} className="input w-full text-xs" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">E-mail</label>
              <input value={f.email} onChange={set('email')} className="input w-full text-xs" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nota pública</label>
              <textarea value={f.public_notes} onChange={set('public_notes')} rows={2} className="input w-full text-xs resize-none" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nota reservada</label>
              <textarea value={f.confidential_notes} onChange={set('confidential_notes')} rows={2} className="input w-full text-xs resize-none" />
            </div>
          </div>
          {error && (
            <p className="text-brand-700 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2">{error}</p>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <button type="button" onClick={onClose} className="btn-secondary text-xs py-2 px-4">Cancelar</button>
            <button type="submit" disabled={pending} className="btn-primary text-xs py-2 px-5">
              {pending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Salvar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
