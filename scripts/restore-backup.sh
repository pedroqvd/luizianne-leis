#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Script de Restauração de Emergência — Plataforma Senadora Luizianne Lins
# Suporta:
#   1) Arquivo .dump.enc (gerado automaticamente a cada 3 dias pelo GitHub Actions)
#   2) Arquivo .json.gz  (baixado em 1 clique em /configuracoes -> Segurança)
#
# Uso:
#   BACKUP_ENCRYPTION_KEY="sua-chave" DATABASE_URL="postgresql://..." \
#     ./scripts/restore-backup.sh caminho/do/arquivo.dump.enc
# ==============================================================================

FILE="${1:-}"
if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "Uso: DATABASE_URL='postgresql://...' BACKUP_ENCRYPTION_KEY='...' $0 <arquivo.dump.enc | arquivo.json.gz>"
  exit 1
fi

if [ -z "${DATABASE_URL:-}" ]; then
  echo "Erro: defina DATABASE_URL com o banco de destino antes de restaurar."
  exit 1
fi

umask 077
TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

case "$FILE" in
  *.dump.enc)
    if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
      echo "Erro: defina BACKUP_ENCRYPTION_KEY para descriptografar o arquivo .dump.enc"
      exit 1
    fi
    echo "[restore] Descriptografando $FILE com AES-256-CBC (PBKDF2 600k)..."
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 \
      -in "$FILE" \
      -out "$TMP_DIR/restored.dump" \
      -pass env:BACKUP_ENCRYPTION_KEY

    echo "[restore] Restaurando tabelas operacionais via pg_restore..."
    pg_restore \
      --dbname="$DATABASE_URL" \
      --data-only \
      --disable-triggers \
      --no-owner \
      --no-privileges \
      "$TMP_DIR/restored.dump"
    echo "[restore] Restauração concluída com sucesso!"
    ;;

  *.json.gz)
    echo "[restore] Descompactando pacote JSON $FILE..."
    gzip -dc "$FILE" > "$TMP_DIR/bundle.json"
    echo "[restore] Validando integridade SHA-256 do pacote..."
    node -e '
      const fs = require("fs");
      const crypto = require("crypto");
      const raw = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      const actual = crypto.createHash("sha256").update(JSON.stringify(raw.tables), "utf8").digest("hex");
      if (actual !== raw.sha256_tables) {
        console.error("ERRO: Checksum SHA-256 divergente! Arquivo corrompido ou adulterado.");
        process.exit(2);
      }
      console.log("Integridade SHA-256 validada:", actual);
      console.log("Registros disponíveis para restauração:", raw.row_counts);
    ' "$TMP_DIR/bundle.json"
    echo "[restore] Pacote íntegro extraído em: $TMP_DIR/bundle.json"
    ;;

  *)
    echo "Formato desconhecido. Use um arquivo .dump.enc ou .json.gz."
    exit 1
    ;;
esac
