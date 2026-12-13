#!/usr/bin/env bash
# Starts a critic session: VC_AGENT_ROLE=critic makes the protect-locked hook block every
# edit and every shell write outside /tmp/critic (F18). Edit tools are also disallowed.
# Usage: scripts/critic.sh "<what to judge>"
set -euo pipefail
mkdir -p /tmp/critic
cd "$(dirname "$0")/.."
VC_AGENT_ROLE=critic exec claude -p --agent critic \
  --disallowedTools Edit Write MultiEdit NotebookEdit \
  "$@"
