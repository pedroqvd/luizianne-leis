'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ALL_TABS } from '@/lib/navigation';
import {
  inviteTeamMember,
  removeTeamMember,
  toggleSubscription,
  updateUserRole,
} from '@/app/(app)/actions/team';
import { updateTabPermission, setAllTabsForUser } from '@/app/(app)/actions/permissions';
import {
  triggerConnectorSyncAction,
  updateMyProfileAction,
  type SyncConnectorTarget,
} from '@/app/(app)/actions/settings';
import { logMfaAuditAction } from '@/app/auth/actions';
import { createClient } from '@/lib/supabase/client';
import {
  Users,
  Activity,
  ShieldCheck,
  UserCircle,
  UserPlus,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Loader2,
  Lock,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Bell,
  Download,
  DatabaseBackup,
  Search,
  Smartphone,
} from 'lucide-react';

export interface MemberRow {
  id: string;
  email: string;
  name: string | null;
  role: string;
  created_at: string;
}

export interface NotificationAreaRow {
  id: number;
  slug: string;
  label: string;
}

export interface AuditLogRow {
  id: number;
  actor_email: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  severity?: 'info' | 'warning' | 'critical' | null;
  ip_hash?: string | null;
  prev_hash?: string | null;
  row_hash?: string | null;
  created_at: string;
}

export interface ConnectorRow {
  key: string;
  name: string;
  source: string;
  records: number;
  lastSync: string | null;
  status: string;
  hasWarning?: boolean;
  syncTarget?: SyncConnectorTarget;
}

interface Props {
  isAdmin: boolean;
  currentUser: {
    id: string;
    email: string;
    name: string;
    role: string;
  };
  initialTab?: string;
  members: MemberRow[];
  areas: NotificationAreaRow[];
  subscriptions: Record<string, boolean>; // `${userId}:${areaId}` -> enabled
  tabPermissions: Record<string, Record<string, boolean>>; // userId -> slug -> enabled
  connectors: ConnectorRow[];
  checkedAt?: string | null;
  auditLogs: AuditLogRow[];
  chainVerified?: boolean;
  lastBackupAt?: string | null;
}

function fmtDateTime(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const ACTION_LABELS: Record<string, string> = {
  TEAM_INVITE_MEMBER: 'Convite de membro',
  TEAM_REMOVE_MEMBER: 'Remoção de membro',
  TEAM_UPDATE_ROLE: 'Alteração de papel',
  TEAM_UPDATE_NAME: 'Atualização de nome',
  TEAM_UPDATE_TAB_PERMISSION: 'Permissão de aba',
  TEAM_SET_ALL_TABS: 'Permissão em lote',
  TEAM_TOGGLE_SUBSCRIPTION: 'Alerta por e-mail',
  SETTINGS_MANUAL_SYNC: 'Sincronização manual',
  PROFILE_UPDATE_NAME: 'Atualização de perfil',
  PRESENCE_CREATE: 'Nova presença',
  PRESENCE_UPDATE: 'Edição de presença',
  PRESENCE_DELETE: 'Exclusão de presença',
  DEMANDA_CREATE: 'Nova demanda',
  DEMANDA_UPDATE: 'Edição de demanda',
  DEMANDA_DELETE: 'Exclusão de demanda',
  DEMAND_FROM_PRESENCE: 'Demanda via presença',
  RECEPTION_PIN_UPDATE: 'Troca de PIN da recepção',
  RECEPTION_PIN_INVALID: 'Tentativa inválida de PIN',
  RECEPTION_PIN_LOCKOUT: 'Bloqueio por força bruta no PIN',
  AUTH_LOGIN_FAILED: 'Falha de login',
  AUTH_LOGIN_LOCKOUT: 'Bloqueio por força bruta no login',
  MFA_ENROLL: 'Ativação de 2FA',
  MFA_UNENROLL: 'Remoção de 2FA',
  MFA_VERIFY_SUCCESS: 'Login com 2FA validado',
  CABINET_BACKUP_EXPORT: 'Download de backup do gabinete',
  AUDIT_EXPORT_CSV: 'Exportação CSV de auditoria',
};

export function ConfiguracoesClient({
  isAdmin,
  currentUser,
  initialTab,
  members: initialMembers,
  areas,
  subscriptions: initialSubs,
  tabPermissions: initialPerms,
  connectors,
  checkedAt,
  auditLogs,
  chainVerified = true,
  lastBackupAt = null,
}: Props) {
  const router = useRouter();
  const defaultTab = isAdmin
    ? initialTab === 'integracoes' || initialTab === 'seguranca' || initialTab === 'conta'
      ? initialTab
      : 'equipe'
    : 'conta';

  const [activeTab, setActiveTab] = useState<'equipe' | 'integracoes' | 'seguranca' | 'conta'>(
    defaultTab,
  );

  // Estado otimista de Equipe & Acessos
  const [members, setMembers] = useState(initialMembers);
  const [subs, setSubs] = useState(initialSubs);
  const [perms, setPerms] = useState(initialPerms);

  // Convite inline
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<'member' | 'admin'>('member');
  const [invLoading, setInvLoading] = useState(false);

  // Sincronização manual
  const [syncingKey, setSyncingKey] = useState<string | null>(null);

  // Filtros de Auditoria
  const [auditSeverityFilter, setAuditSeverityFilter] = useState<'all' | 'critical' | 'warning' | 'info'>('all');
  const [auditQuery, setAuditQuery] = useState('');

  // Minha Conta + 2FA TOTP
  const [myName, setMyName] = useState(currentUser.name);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [pwLoading, setPwLoading] = useState(false);

  const [mfaVerifiedFactorId, setMfaVerifiedFactorId] = useState<string | null>(null);
  const [mfaEnrollData, setMfaEnrollData] = useState<{
    factorId: string;
    qrCode: string;
    secret: string;
  } | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [mfaLoading, setMfaLoading] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.mfa
      .listFactors()
      .then(({ data }) => {
        const verified = data?.totp?.find((f) => f.status === 'verified');
        setMfaVerifiedFactorId(verified?.id ?? null);
      })
      .catch(() => undefined);
  }, []);

  const filteredAuditLogs = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return auditLogs.filter((log) => {
      const sev = log.severity ?? 'info';
      if (auditSeverityFilter !== 'all' && sev !== auditSeverityFilter) return false;
      if (!q) return true;
      const label = (ACTION_LABELS[log.action] ?? log.action).toLowerCase();
      return (
        label.includes(q) ||
        log.action.toLowerCase().includes(q) ||
        (log.actor_email ?? '').toLowerCase().includes(q) ||
        log.resource_type.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSeverityFilter, auditQuery]);

  async function handleStartMfaEnroll() {
    setMfaLoading(true);
    setFeedback(null);
    const supabase = createClient();
    // Limpa fatores não verificados pendentes antes de gerar novo QR Code
    const { data: existing } = await supabase.auth.mfa.listFactors().catch(() => ({ data: null }));
    for (const f of existing?.all ?? []) {
      if (f.status === 'unverified') {
        await supabase.auth.mfa.unenroll({ factorId: f.id }).catch(() => undefined);
      }
    }

    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Gabinete Luizianne Lins',
    });
    setMfaLoading(false);
    if (error || !data) {
      setFeedback({ type: 'err', text: error?.message ?? 'Não foi possível iniciar o 2FA.' });
      return;
    }
    setMfaEnrollData({
      factorId: data.id,
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
    });
    setMfaVerifyCode('');
  }

  async function handleConfirmMfaEnroll(e: React.FormEvent) {
    e.preventDefault();
    if (!mfaEnrollData) return;
    const code = mfaVerifyCode.replace(/\D/g, '');
    if (code.length !== 6) {
      setFeedback({ type: 'err', text: 'Digite o código de 6 dígitos do aplicativo autenticador.' });
      return;
    }
    setMfaLoading(true);
    setFeedback(null);
    const supabase = createClient();
    const { error } = await supabase.auth.mfa.challengeAndVerify({
      factorId: mfaEnrollData.factorId,
      code,
    });
    setMfaLoading(false);
    if (error) {
      setFeedback({ type: 'err', text: 'Código inválido. Confira o horário do celular e tente novamente.' });
      return;
    }
    await logMfaAuditAction('MFA_ENROLL').catch(() => undefined);
    setMfaVerifiedFactorId(mfaEnrollData.factorId);
    setMfaEnrollData(null);
    setMfaVerifyCode('');
    setFeedback({ type: 'ok', text: 'Autenticação em 2 etapas (2FA) ativada com sucesso!' });
  }

  async function handleDisableMfa() {
    if (!mfaVerifiedFactorId) return;
    setMfaLoading(true);
    setFeedback(null);
    const supabase = createClient();
    const { error } = await supabase.auth.mfa.unenroll({ factorId: mfaVerifiedFactorId });
    setMfaLoading(false);
    if (error) {
      setFeedback({ type: 'err', text: error.message });
      return;
    }
    await logMfaAuditAction('MFA_UNENROLL').catch(() => undefined);
    setMfaVerifiedFactorId(null);
    setFeedback({ type: 'ok', text: 'Autenticação em 2 etapas removida.' });
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!invEmail.trim()) return;
    setInvLoading(true);
    setFeedback(null);
    const res = await inviteTeamMember(invEmail.trim(), invName.trim(), invRole);
    setInvLoading(false);
    if ('error' in res && res.error) {
      setFeedback({ type: 'err', text: res.error });
    } else {
      setFeedback({ type: 'ok', text: `Convite enviado para ${invEmail.trim()}` });
      setInvEmail('');
      setInvName('');
      router.refresh();
    }
  }

  function handleRoleChange(userId: string, role: 'admin' | 'member') {
    setMembers((ms) => ms.map((m) => (m.id === userId ? { ...m, role } : m)));
    startTransition(async () => {
      try {
        await updateUserRole(userId, role);
      } catch (e: any) {
        setFeedback({ type: 'err', text: e.message ?? 'Erro ao alterar papel.' });
        router.refresh();
      }
    });
  }

  function handleRemoveMember(userId: string, label: string) {
    if (!confirm(`Remover ${label} da plataforma?`)) return;
    setMembers((ms) => ms.filter((m) => m.id !== userId));
    startTransition(async () => {
      try {
        await removeTeamMember(userId);
        setFeedback({ type: 'ok', text: 'Membro removido.' });
      } catch (e: any) {
        setFeedback({ type: 'err', text: e.message ?? 'Erro ao remover membro.' });
        router.refresh();
      }
    });
  }

  function handleToggleTab(userId: string, slug: string) {
    const curUserPerms = perms[userId] ?? {};
    const next = !(curUserPerms[slug] ?? true);
    setPerms((p) => ({
      ...p,
      [userId]: { ...(p[userId] ?? {}), [slug]: next },
    }));
    startTransition(async () => {
      try {
        await updateTabPermission(userId, slug, next);
      } catch {
        setPerms((p) => ({
          ...p,
          [userId]: { ...(p[userId] ?? {}), [slug]: !next },
        }));
      }
    });
  }

  function handleResetAllTabs(userId: string, enabled: boolean) {
    const nextMap = Object.fromEntries(ALL_TABS.map((t) => [t.slug, enabled]));
    setPerms((p) => ({ ...p, [userId]: nextMap }));
    startTransition(async () => {
      try {
        await setAllTabsForUser(userId, enabled);
      } catch {
        router.refresh();
      }
    });
  }

  function handleToggleAlert(userId: string, areaId: number) {
    const key = `${userId}:${areaId}`;
    const next = !subs[key];
    setSubs((s) => ({ ...s, [key]: next }));
    startTransition(async () => {
      try {
        await toggleSubscription(userId, areaId, next);
      } catch {
        setSubs((s) => ({ ...s, [key]: !next }));
      }
    });
  }

  function handleManualSync(target: SyncConnectorTarget) {
    setSyncingKey(target);
    setFeedback(null);
    startTransition(async () => {
      try {
        await triggerConnectorSyncAction(target);
        setFeedback({
          type: 'ok',
          text:
            target === 'all'
              ? 'Sincronização geral disparada com sucesso.'
              : `Conector "${target}" sincronizado com sucesso.`,
        });
        router.refresh();
      } catch (e: any) {
        setFeedback({
          type: 'err',
          text: e.message ?? 'Falha ao disparar sincronização.',
        });
      } finally {
        setSyncingKey(null);
      }
    });
  }

  function handleSaveMyProfile(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      try {
        await updateMyProfileAction(myName);
        setFeedback({ type: 'ok', text: 'Nome atualizado.' });
      } catch (err: any) {
        setFeedback({ type: 'err', text: err.message ?? 'Erro ao salvar nome.' });
      }
    });
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 8) {
      setFeedback({ type: 'err', text: 'A senha deve ter no mínimo 8 caracteres.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'err', text: 'As senhas não coincidem.' });
      return;
    }
    setPwLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setPwLoading(false);
    if (error) {
      setFeedback({ type: 'err', text: error.message });
    } else {
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({ type: 'ok', text: 'Senha atualizada com sucesso.' });
    }
  }

  function setAppearance(mode: 'light' | 'dark') {
    const root = document.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    root.classList.toggle('light', mode === 'light');
    try {
      localStorage.setItem('theme', mode);
    } catch {
      // ignora se bloqueado
    }
  }

  const adminsCount = members.filter((m) => m.role === 'admin').length;
  const advisorsCount = members.length - adminsCount;

  return (
    <div className="space-y-5 animate-fade-in-up">
      {/* Cabeçalho enxuto + Navegação Interna */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="page-title">Configurações</h1>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white border border-[#E2E8F0] shadow-card overflow-x-auto no-scrollbar self-start sm:self-auto">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('equipe')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  activeTab === 'equipe'
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Equipe ({members.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('integracoes')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  activeTab === 'integracoes'
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                Integrações
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('seguranca')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  activeTab === 'seguranca'
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Auditoria
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('conta')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              activeTab === 'conta'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <UserCircle className="w-3.5 h-3.5" />
            Minha Conta
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-medium border flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-brand-50 text-brand-700 border-brand-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-60 hover:opacity-100 ml-3"
          >
            ✕
          </button>
        </div>
      )}

      {/* ABA 1: EQUIPE & ACESSOS (UNIFICADA) */}
      {isAdmin && activeTab === 'equipe' && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="stat-card">
              <p className="section-label">Membros</p>
              <p className="text-2xl font-bold text-slate-900 tabular mt-1">{members.length}</p>
            </div>
            <div className="stat-card">
              <p className="section-label">Admins</p>
              <p className="text-2xl font-bold text-brand-600 tabular mt-1">{adminsCount}</p>
            </div>
            <div className="stat-card">
              <p className="section-label">Assessores</p>
              <p className="text-2xl font-bold text-slate-900 tabular mt-1">{advisorsCount}</p>
            </div>
          </div>

          {/* Barra enxuta de convite */}
          <form
            onSubmit={handleInvite}
            className="card-surface p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5"
          >
            <div className="flex-1">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nome</label>
              <input
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                placeholder="Ex: Marinete"
                className="input text-xs py-2"
              />
            </div>
            <div className="flex-1">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                E-mail *
              </label>
              <input
                type="email"
                required
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
                placeholder="nome@gabinete.leg.br"
                className="input text-xs py-2"
              />
            </div>
            <div className="sm:w-40">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Papel</label>
              <select
                value={invRole}
                onChange={(e) => setInvRole(e.target.value as 'member' | 'admin')}
                className="input text-xs py-2"
              >
                <option value="member">Assessor</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <button type="submit" disabled={invLoading} className="btn-primary text-xs py-2 shrink-0">
              {invLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              Convidar
            </button>
          </form>

          {/* Tabela Unificada Densa: Membro + Papel + Abas Liberadas + Alertas + Ações */}
          <div className="card-surface overflow-hidden">
            <div className="overflow-x-auto">
              <table className="table-dense text-xs">
                <thead>
                  <tr>
                    <th>Membro</th>
                    <th>Papel</th>
                    <th>Abas Liberadas (clique p/ alternar)</th>
                    {areas.length > 0 && <th>Alertas E-mail</th>}
                    <th className="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => {
                    const isSelf = m.id === currentUser.id;
                    const userPerms = perms[m.id] ?? {};
                    return (
                      <tr key={m.id}>
                        <td className="min-w-[180px]">
                          <p className="font-semibold text-slate-900">
                            {m.name ?? '—'}
                            {isSelf && (
                              <span className="ml-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                                você
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-400">{m.email}</p>
                        </td>

                        <td className="w-32">
                          {isSelf ? (
                            <span className="badge bg-brand-50 text-brand-700 border-brand-200 text-[11px]">
                              Admin
                            </span>
                          ) : (
                            <select
                              value={m.role}
                              disabled={pending}
                              onChange={(e) =>
                                handleRoleChange(m.id, e.target.value as 'admin' | 'member')
                              }
                              className="input text-xs py-1 px-2 w-28"
                            >
                              <option value="member">Assessor</option>
                              <option value="admin">Admin</option>
                            </select>
                          )}
                        </td>

                        <td>
                          {m.role === 'admin' ? (
                            <span className="text-[11px] text-slate-400 font-medium">
                              Todas as abas liberadas
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1">
                              {ALL_TABS.map(({ slug, shortLabel }) => {
                                const allowed = userPerms[slug] ?? true;
                                return (
                                  <button
                                    key={slug}
                                    type="button"
                                    disabled={pending}
                                    onClick={() => handleToggleTab(m.id, slug)}
                                    className={`px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors ${
                                      allowed
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:opacity-85'
                                        : 'bg-slate-100 text-slate-400 border-slate-200 line-through'
                                    }`}
                                  >
                                    {shortLabel}
                                  </button>
                                );
                              })}
                              <button
                                type="button"
                                disabled={pending}
                                onClick={() => handleResetAllTabs(m.id, true)}
                                className="ml-1 text-[10px] text-slate-400 hover:text-slate-700 underline"
                              >
                                todas
                              </button>
                            </div>
                          )}
                        </td>

                        {areas.length > 0 && (
                          <td>
                            <div className="flex flex-wrap items-center gap-1">
                              {areas.map((a) => {
                                const on = Boolean(subs[`${m.id}:${a.id}`]);
                                return (
                                  <button
                                    key={a.id}
                                    type="button"
                                    disabled={pending}
                                    onClick={() => handleToggleAlert(m.id, a.id)}
                                    title={`${on ? 'Desativar' : 'Ativar'} alerta: ${a.label}`}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-medium transition-colors ${
                                      on
                                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                                        : 'bg-white text-slate-400 border-[#E2E8F0]'
                                    }`}
                                  >
                                    <Bell className="w-2.5 h-2.5" />
                                    {a.label}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                        )}

                        <td className="text-right w-14">
                          {!isSelf && (
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => handleRemoveMember(m.id, m.name ?? m.email)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50 transition-colors"
                              title="Remover membro"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: INTEGRAÇÕES & SINCRONIZAÇÃO */}
      {isAdmin && activeTab === 'integracoes' && (
        <div className="card-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-900">Conectores Oficiais</span>
              {checkedAt && (
                <span className="text-slate-400 tabular">· {fmtDateTime(checkedAt)}</span>
              )}
            </div>

            <button
              type="button"
              disabled={pending}
              onClick={() => handleManualSync('all')}
              className="btn-primary text-xs py-1.5 px-3"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncingKey === 'all' ? 'animate-spin' : ''}`}
              />
              Sincronizar Tudo
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="table-dense text-xs">
              <thead>
                <tr>
                  <th>Conector</th>
                  <th>Fonte</th>
                  <th className="text-right">Registros</th>
                  <th>Último Sync</th>
                  <th>Status</th>
                  <th className="text-right">Ação</th>
                </tr>
              </thead>
              <tbody>
                {connectors.map((c) => (
                  <tr key={c.key}>
                    <td className="font-semibold text-slate-900">{c.name}</td>
                    <td className="font-mono text-[11px] text-slate-500">{c.source}</td>
                    <td className="text-right tabular font-semibold text-slate-900">
                      {c.records.toLocaleString('pt-BR')}
                    </td>
                    <td className="tabular text-slate-500">{fmtDateTime(c.lastSync)}</td>
                    <td>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                          c.hasWarning
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {c.hasWarning ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <CheckCircle2 className="w-3 h-3" />
                        )}
                        {c.status}
                      </span>
                    </td>
                    <td className="text-right">
                      {c.syncTarget ? (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => handleManualSync(c.syncTarget!)}
                          className="btn-secondary text-[11px] py-1 px-2.5"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${
                              syncingKey === c.syncTarget ? 'animate-spin' : ''
                            }`}
                          />
                          Sincronizar
                        </button>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ABA 3: SEGURANÇA, BACKUP & AUDITORIA */}
      {isAdmin && activeTab === 'seguranca' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="stat-card">
              <p className="section-label">Visibilidade & Arquivos</p>
              <p className="text-sm font-bold text-emerald-700 mt-1">100% Interna · Privados</p>
            </div>
            <div className="stat-card">
              <p className="section-label">Firewall de Borda</p>
              <p className="text-sm font-bold text-slate-900 mt-1">CSP + Helmet + CORS</p>
            </div>
            <div className="stat-card">
              <p className="section-label">Anti-Força-Bruta</p>
              <p className="text-sm font-bold text-slate-900 mt-1">Lockout Login & PIN</p>
            </div>
            <div className="stat-card">
              <p className="section-label">Auditoria Append-Only</p>
              <p
                className={`text-sm font-bold mt-1 ${
                  chainVerified ? 'text-emerald-700' : 'text-brand-700'
                }`}
              >
                {chainVerified ? 'Cadeia SHA-256 Íntegra' : 'Atenção: divergência'}
              </p>
            </div>
          </div>

          {/* Central de Backup Sazonal & Recuperação (Custo R$ 0) */}
          <div className="card-surface p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <DatabaseBackup className="w-4 h-4 text-brand-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Backup do Gabinete (Custo R$ 0)
                </h2>
                <span className="badge bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px]">
                  Automático a cada 3 dias (AES-256)
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Última cópia manual:{' '}
                <strong className="text-slate-700">
                  {lastBackupAt ? fmtDateTime(lastBackupAt) : 'Ainda não baixada'}
                </strong>
                . Guarde uma cópia semanal em pendrive ou pasta segura.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href="/api/admin/backup?format=json"
                className="btn-primary text-xs py-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Backup Completo (.json.gz)
              </a>
              <a
                href="/api/admin/backup?format=csv"
                className="btn-secondary text-xs py-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Planilha Emergência (.csv)
              </a>
            </div>
          </div>

          <div className="card-surface overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-slate-900">
                  Auditoria Imutável ({filteredAuditLogs.length})
                </span>
                <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5 text-[11px]">
                  {(
                    [
                      ['all', 'Todos'],
                      ['critical', 'Crítico'],
                      ['warning', 'Alerta'],
                      ['info', 'Info'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setAuditSeverityFilter(key)}
                      className={`px-2 py-0.5 rounded font-medium ${
                        auditSeverityFilter === key
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={auditQuery}
                    onChange={(e) => setAuditQuery(e.target.value)}
                    placeholder="Filtrar usuário ou ação…"
                    className="input text-xs pl-8 py-1 h-7 w-44 sm:w-52"
                  />
                </div>
                <a
                  href="/api/admin/audit-export"
                  className="btn-secondary text-xs py-1 h-7"
                >
                  <Download className="w-3 h-3" /> CSV
                </a>
              </div>
            </div>

            {filteredAuditLogs.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Nenhum registro encontrado para este filtro.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-dense text-xs">
                  <thead>
                    <tr>
                      <th>Data / Hora</th>
                      <th>Nível</th>
                      <th>Usuário</th>
                      <th>Ação</th>
                      <th>Recurso</th>
                      <th>Hash SHA-256</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAuditLogs.map((log) => {
                      const sev = log.severity ?? 'info';
                      const sevStyle =
                        sev === 'critical'
                          ? 'bg-brand-50 text-brand-700 border border-brand-200'
                          : sev === 'warning'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-slate-100 text-slate-600';
                      const sevLabel =
                        sev === 'critical' ? 'Crítico' : sev === 'warning' ? 'Alerta' : 'Info';
                      return (
                        <tr key={log.id}>
                          <td className="tabular text-slate-500 whitespace-nowrap">
                            {fmtDateTime(log.created_at)}
                          </td>
                          <td>
                            <span className={`badge text-[10px] ${sevStyle}`}>{sevLabel}</span>
                          </td>
                          <td className="font-medium text-slate-900">
                            {log.actor_email ?? 'Sistema / Recepção'}
                          </td>
                          <td>
                            <span className="badge bg-slate-100 text-slate-700 text-[11px]">
                              {ACTION_LABELS[log.action] ?? log.action}
                            </span>
                          </td>
                          <td className="text-slate-500 font-mono text-[11px]">
                            {log.resource_type}
                            {log.resource_id ? ` #${log.resource_id}` : ''}
                          </td>
                          <td className="text-slate-400 font-mono text-[10px] whitespace-nowrap">
                            {log.row_hash ? log.row_hash.slice(0, 10) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 4: MINHA CONTA (TODOS OS MEMBROS) */}
      {activeTab === 'conta' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Perfil + Tema */}
          <div className="card-surface p-5 space-y-5">
            <form onSubmit={handleSaveMyProfile} className="space-y-3 text-xs">
              <h2 className="text-sm font-bold text-slate-900">Perfil</h2>

              <div>
                <label className="block font-medium text-slate-600 mb-1">E-mail</label>
                <input value={currentUser.email} disabled className="input text-xs opacity-70" />
              </div>

              <div>
                <label className="block font-medium text-slate-600 mb-1">Nome de exibição</label>
                <input
                  value={myName}
                  onChange={(e) => setMyName(e.target.value)}
                  className="input text-xs"
                  required
                />
              </div>

              <button type="submit" disabled={pending} className="btn-primary text-xs">
                Salvar Nome
              </button>
            </form>

            <div className="pt-4 border-t border-[#E2E8F0] space-y-2 text-xs">
              <span className="font-semibold text-slate-900 block">Aparência</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAppearance('light')}
                  className="btn-secondary text-xs py-1.5"
                >
                  <Sun className="w-3.5 h-3.5" /> Modo Claro
                </button>
                <button
                  type="button"
                  onClick={() => setAppearance('dark')}
                  className="btn-secondary text-xs py-1.5"
                >
                  <Moon className="w-3.5 h-3.5" /> Modo Escuro
                </button>
              </div>
            </div>
          </div>

          {/* Segurança da Senha + 2FA TOTP */}
          <div className="space-y-4">
            <div className="card-surface p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-brand-600" />
                  Autenticação em 2 Etapas (2FA)
                </h2>
                {mfaVerifiedFactorId ? (
                  <span className="badge bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px]">
                    Ativo
                  </span>
                ) : (
                  <span className="badge bg-slate-100 text-slate-600 text-[10px]">
                    Desativado
                  </span>
                )}
              </div>

              {mfaVerifiedFactorId ? (
                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-slate-600">
                    Sua conta exige código de 6 dígitos no login.
                  </span>
                  <button
                    type="button"
                    disabled={mfaLoading}
                    onClick={handleDisableMfa}
                    className="btn-secondary text-xs py-1.5"
                  >
                    {mfaLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Desativar 2FA'}
                  </button>
                </div>
              ) : mfaEnrollData ? (
                <form onSubmit={handleConfirmMfaEnroll} className="space-y-3 pt-1">
                  <p className="text-slate-600">
                    Escaneie o QR Code abaixo no Google Authenticator, Authy ou Senhas da Apple e digite o código de 6 dígitos:
                  </p>
                  <div className="flex flex-col sm:flex-row items-center gap-4 p-3 rounded-lg border border-[#E2E8F0] bg-[#FAFAFA]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={mfaEnrollData.qrCode}
                      alt="QR Code 2FA"
                      className="w-32 h-32 rounded bg-white p-1 border border-[#E2E8F0]"
                    />
                    <div className="space-y-2 flex-1 w-full">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                          Chave manual
                        </span>
                        <code className="text-[11px] font-mono text-slate-700 break-all select-all">
                          {mfaEnrollData.secret}
                        </code>
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={mfaVerifyCode}
                        onChange={(e) => setMfaVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Código de 6 dígitos"
                        required
                        className="input text-xs font-mono tracking-widest"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="submit" disabled={mfaLoading} className="btn-primary text-xs">
                      {mfaLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Confirmar e Ativar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMfaEnrollData(null);
                        setMfaVerifyCode('');
                      }}
                      className="btn-secondary text-xs"
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-slate-500">
                    Proteja seu login com aplicativo autenticador gratuito.
                  </span>
                  <button
                    type="button"
                    disabled={mfaLoading}
                    onClick={handleStartMfaEnroll}
                    className="btn-primary text-xs py-1.5 shrink-0"
                  >
                    {mfaLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Ativar 2FA'}
                  </button>
                </div>
              )}
            </div>

            <div className="card-surface p-5">
              <form onSubmit={handleChangePassword} className="space-y-3 text-xs">
                <h2 className="text-sm font-bold text-slate-900">Alterar Senha</h2>

                <div>
                  <label className="block font-medium text-slate-600 mb-1">Nova senha</label>
                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPw ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Mínimo 8 caracteres"
                      minLength={8}
                      required
                      className="input text-xs pl-8 pr-8"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-600 mb-1">Confirmar senha</label>
                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPw ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita a nova senha"
                      minLength={8}
                      required
                      className="input text-xs pl-8"
                    />
                  </div>
                </div>

                <button type="submit" disabled={pwLoading} className="btn-primary text-xs">
                  {pwLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Atualizar Senha'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
