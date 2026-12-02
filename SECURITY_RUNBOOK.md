# Runbook de Segurança, Backup Sazonal & Resposta a Incidentes (Custo R$ 0)

Este guia resume a operação de segurança e recuperação de desastres da Plataforma Interna do Gabinete da Senadora Luizianne Lins sem nenhum custo mensal adicional.

---

## 1. Estratégia de Backup "3-2-1" a Custo R$ 0,00

Os dados das APIs públicas (Câmara, Senado, PNCP e Portal da Transparência) podem ser ressincronizados a qualquer momento automaticamente. Já os **dados humanos do gabinete** (`Presença`, `Contatos`, `Demandas`, `Despachos`, `Rastreamento de Emendas`, `Articulação`, `Usuários` e `Auditoria`) contam com **3 camadas gratuitas**:

1. **Automático a cada 3 dias (`backup-db.yml`):**
   - Roda sozinho no GitHub Actions (`0 6 */3 * *` — a cada 3 dias às 03h BRT), gerando dump PostgreSQL comprimido e **criptografado com AES-256-CBC + PBKDF2 (600.000 iterações)**.
   - Retém **30 dias** de snapshots de 3 em 3 dias + **90 dias** para o checkpoint sazonal do início de cada mês.
   - Consome menos de **8 min/mês** e **~30 MB** (bem abaixo da franquia gratuita de 2.000 min e 500 MB do GitHub).
2. **Cópia Sazonal em 1 Clique (Semanal / Quinzenal em `/configuracoes`):**
   - Em **Configurações → Segurança**, o administrador baixa em 1 clique:
     - `Backup Completo (.json.gz)` (com assinatura SHA-256 de integridade);
     - `Planilha Emergência (.csv)` (abre direto no Excel/LibreOffice mesmo sem internet ou sistema).
   - **Rotina recomendada ao gabinete:** toda segunda-feira (ou quinzenalmente), baixar os 2 arquivos e salvar em um pendrive/HD externo do gabinete.

### Como ativar o backup automático de 3 em 3 dias no GitHub
1. *(Altamente recomendado e gratuito)* Em **GitHub → Settings → General → Danger Zone**, mude a visibilidade do repositório para **Private** (Vercel e Render gratuitos continuam funcionando normalmente com repositórios privados).
2. Em **GitHub → Settings → Secrets and variables → Actions**, crie 2 *Repository Secrets*:
   - `BACKUP_DATABASE_URL`: URI PostgreSQL do projeto Supabase (`postgresql://postgres.[ref]:[senha]@aws-0-...pooler.supabase.com:5432/postgres`);
   - `BACKUP_ENCRYPTION_KEY`: frase-senha forte de **32+ caracteres** anotada fora da nuvem (sem ela, ninguém consegue abrir o `.dump.enc`).

---

## 2. Como Restaurar em Caso de Ataque ou Perda de Dados

```bash
chmod +x scripts/restore-backup.sh

# Restaurar um backup criptografado do GitHub Actions (.dump.enc) em qualquer Postgres (Supabase ou Docker local):
DATABASE_URL="postgresql://usuario:senha@host:5432/banco" \
BACKUP_ENCRYPTION_KEY="sua-chave-secreta" \
./scripts/restore-backup.sh gabinete-20261202-060000Z.dump.enc

# Validar integridade SHA-256 de um pacote baixado pela tela de Configurações (.json.gz):
DATABASE_URL="postgresql://localhost:5432/luizianne" \
./scripts/restore-backup.sh backup-gabinete-luizianne-2026-12-02.json.gz
```

---

## 3. Resposta Rápida a Incidente (Suspeita de Conta ou Chave Vazada)

1. **Bloquear acesso imediato:**
   - Trocar o PIN da recepção em `/presenca` (6–8 dígitos);
   - Remover ou rebaixar a conta comprometida em `/configuracoes` e revogar a sessão no painel do Supabase Auth.
2. **Rotacionar segredos (10 minutos):**
   - Gerar novo `ADMIN_TOKEN` e `CRON_SECRET` (atualizar no Render, Vercel e GitHub Secrets);
   - Caso haja suspeita de vazamento de banco/servidor, rotacionar a senha do banco e a `SUPABASE_SERVICE_ROLE_KEY` no Supabase e atualizar na Vercel/Render.
3. **Auditar escopo:**
   - Em **Configurações → Segurança**, verificar o selo **Cadeia SHA-256 Íntegra**, filtrar por nível `Crítico` / `Alerta` e clicar em **CSV** para preservar evidência forense.
