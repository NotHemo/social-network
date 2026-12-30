#!/bin/sh
# Build the images and run Monarch Network.
#
#   ./build.sh          build both images and start the containers
#   ./build.sh logs     follow the container logs
#   ./build.sh stop     stop and remove the containers
#
# Everything the app needs is in the images: the database is created and
# migrated (seed data included) the first time the backend starts.
set -e

cd "$(dirname "$0")"

# "docker compose" is the v2 plugin; older installs only have the separate
# docker-compose binary. Use whichever is actually present.
if docker compose version >/dev/null 2>&1; then
  compose="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  compose="docker-compose"
else
  echo "Docker is required: install Docker Desktop or the docker engine first." >&2
  exit 1
fi

case "${1:-up}" in
  logs)      exec $compose logs -f ;;
  stop|down) exec $compose down ;;
  up)        ;;
  *)         echo "usage: $0 [up|logs|stop]" >&2; exit 2 ;;
esac

$compose up --build -d

cat <<'EOF'

  Monarch Network is up.

    Frontend   http://localhost:3000
    Backend    http://localhost:8080

  Sign in with a seeded account (password is the nickname + "123!"):

    alice@test.dev / Alice123!    public profile, has posts, groups and a chat with Bob
    bob@test.dev   / Bob123!      private profile, for testing follow requests

  ./build.sh logs    follow the logs
  ./build.sh stop    stop and remove the containers

EOF
