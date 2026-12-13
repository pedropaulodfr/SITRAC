#!/data/data/com.termux/files/usr/bin/sh
# Inicia o SITRAC (producao). Segredos ficam em .env.prod (chmod 600), nunca no repositorio.
HOME_DIR=/data/data/com.termux/files/home
cd "$HOME_DIR/sitrac" || exit 1
mkdir -p logs
[ -f logs/sitrac.log ] && [ "$(stat -c%s logs/sitrac.log)" -gt 5000000 ] && mv -f logs/sitrac.log logs/sitrac.log.1
set -a; . ./.env.prod; set +a
export PATH=/data/data/com.termux/files/usr/bin:$PATH
exec node --max-old-space-size=192 "$HOME_DIR/sitrac/dist/server/main.js" >> logs/sitrac.log 2>&1
