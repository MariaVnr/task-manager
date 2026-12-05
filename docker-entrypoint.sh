set -e

: "${DATABASE_URL:?DATABASE_URL is required}"

echo "migrate: schema"
node scripts/migrate.js schema

echo "migrate: data"
node scripts/migrate.js data

echo "migrate: indexes (background)"
(node scripts/migrate.js indexes || echo "migrate: indexes failed" >&2) &

exec node src/server.js