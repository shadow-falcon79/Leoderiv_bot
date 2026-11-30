#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  if command -v pkg >/dev/null 2>&1; then
    echo "Node.js absent : installation de nodejs-lts…"
    pkg install -y nodejs-lts || pkg install -y nodejs
  else
    echo "ERREUR : Node.js est absent et le gestionnaire pkg de Termux est introuvable."
    echo "Installe Node.js dans Termux, puis relance ce script."
    exit 1
  fi
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "ERREUR : npm est introuvable après la vérification de Node.js."
  exit 1
fi

echo "Node : $(node --version)"
echo "Vérification des fichiers JavaScript…"
npm run check

echo "leoGoldX 1.9.30 démarre sur http://127.0.0.1:4173"
echo "Le Global Research Worker démarre avec le serveur ; aucune autorisation de trading n’est donnée au worker."
if command -v termux-open-url >/dev/null 2>&1; then
  (sleep 1; termux-open-url "http://127.0.0.1:4173") >/dev/null 2>&1 &
fi
exec node server.mjs
