#!/data/data/com.termux/files/usr/bin/sh
# Inicia o SITRAC (producao). Segredos ficam em .env.prod (chmod 600), nunca no repositorio.
HOME_DIR=/data/data/com.termux/files/home
cd "$HOME_DIR/sitrac" || exit 1
mkdir -p logs
# Rotacao e retencao dos logs (LGPD): a cada partida, guarda o log anterior com a data e apaga o que passou de 30 dias.
if [ -f logs/sitrac.log ] && [ -s logs/sitrac.log ]; then
  mv -f logs/sitrac.log "logs/sitrac.log.$(date +%Y%m%d-%H%M%S)"
fi
find logs -name 'sitrac.log.*' -mtime +30 -exec rm -f {} \; 2>/dev/null
set -a; . ./.env.prod; set +a
export PATH=/data/data/com.termux/files/usr/bin:$PATH
exec node --max-old-space-size=192 "$HOME_DIR/sitrac/dist/server/main.js" >> logs/sitrac.log 2>&1
