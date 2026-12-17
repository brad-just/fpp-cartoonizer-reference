#!/usr/bin/env bash
# scripts/deploy.sh
# Wrapper for Bicep what-if/deploy across dev|test|prod with extras.
set -euo pipefail

# ---- Config / defaults -------------------------------------------------------
ENV="${ENV:-dev}"                      # dev|test|prod  (can override with -e)
RG_BASE="${RG_BASE:-rg-petapp}"        # resource group prefix
LOCATION_DEFAULT="westus3"             # used if we need to create the RG
ACTION="all"                           # what-if|deploy|outputs|secrets|restart|all
DEPLOY_NAME=""                         # optional custom deployment name
SECRETS_FILE=""                        # optional path to a file exporting STRIPE_* vars
PARAM_DIR="infra/env"
TEMPLATE="infra/main.bicep"

# ---- Helpers -----------------------------------------------------------------
usage() {
  cat <<EOF
Usage: $0 [-e env] [-g resource-group] [-l location] [-a action] [-n name] [-s secrets-file]

  -e  Environment: dev|test|prod (default: $ENV)
  -g  Resource group name (default: \${RG_BASE}-\${ENV})
  -l  Location used when creating resource group (default: $LOCATION_DEFAULT)
  -a  Action: what-if | deploy | outputs | secrets | restart | all   (default: all)
  -n  Deployment name (default: auto with timestamp)
  -s  Secrets file to push to Key Vault (expects STRIPE_* vars)

Examples:
  $0 -e dev -a what-if
  $0 -e dev -a deploy -s .env.secrets
  $0 -e prod -a all -s .env.prod
EOF
  exit 1
}

log()  { printf "\033[1;34m%s\033[0m\n" "$*"; }
warn() { printf "\033[1;33m%s\033[0m\n" "$*"; }
err()  { printf "\033[1;31m%s\033[0m\n" "$*" >&2; }

need() { command -v "$1" >/dev/null 2>&1 || { err "Missing dependency: $1"; exit 2; }; }

# Read a parameter value from the compiled .bicepparam.json safely
param_val() {
  local key="$1"
  jq -r --arg k "$key" '.parameters[$k].value // empty' "$PARAM_JSON" 2>/dev/null || true
}

# ---- Parse args --------------------------------------------------------------
while getopts "e:g:l:a:n:s:h" opt; do
  case "$opt" in
    e) ENV="$OPTARG" ;;
    g) RG="$OPTARG" ;;
    l) LOCATION_DEFAULT="$OPTARG" ;;
    a) ACTION="$OPTARG" ;;
    n) DEPLOY_NAME="$OPTARG" ;;
    s) SECRETS_FILE="$OPTARG" ;;
    h|?) usage ;;
  esac
done
shift $((OPTIND-1))

[[ "${ENV}" =~ ^(dev|test|prod)$ ]] || usage
RG="${RG:-${RG_BASE}-${ENV}}"
PARAM_SRC="${PARAM_DIR}/${ENV}.bicepparam"
PARAM_JSON="${PARAM_DIR}/${ENV}.json"
DEPLOY_NAME="${DEPLOY_NAME:-petapp-${ENV}-$(date +%Y%m%d-%H%M%S)}"

# ---- Preflight ---------------------------------------------------------------
need az
need bicep
need jq

# make sure we're logged in
if ! az account show >/dev/null 2>&1; then
  log "Running 'az login'..."
  az login >/dev/null
fi

# Create RG if missing
if ! az group show -n "$RG" >/dev/null 2>&1; then
  log "Creating resource group: $RG ($LOCATION_DEFAULT)"
  az group create -n "$RG" -l "$LOCATION_DEFAULT" >/dev/null
fi

# Register providers we use (idempotent)
log "Ensuring providers are registered..."
for NS in Microsoft.OperationalInsights Microsoft.Insights Microsoft.KeyVault Microsoft.Network Microsoft.DocumentDB Microsoft.Storage; do
  az provider register --namespace "$NS" >/dev/null || true
done

# Wait for OperationalInsights (App Insights) to fully register
log "Waiting for Microsoft.OperationalInsights to be 'Registered'..."
until [ "$(az provider show -n Microsoft.OperationalInsights --query registrationState -o tsv)" = "Registered" ]; do
  sleep 3; printf "."; done; echo

# Build .bicepparam → JSON (works with older az)
if [ ! -f "$PARAM_SRC" ]; then
  err "Param file not found: $PARAM_SRC"; exit 2
fi
log "Compiling param file → JSON: $PARAM_SRC"
bicep build-params "$PARAM_SRC" >/dev/null

# ---- Actions -----------------------------------------------------------------
do_whatif() {
  log "Running WHAT-IF for $ENV in $RG ..."
  az deployment group what-if -g "$RG" -f "$TEMPLATE" -p @$PARAM_JSON
}

# Optional cleanup to avoid RoleAssignmentExists (dev only)
clean_kv_ra_conflicts() {
  local ADMIN_OID; ADMIN_OID="$(param_val kvAdminObjectId)"
  [ -z "${ADMIN_OID:-}" ] && return 0

  local KV_NAME; KV_NAME="$(az keyvault list -g "$RG" --query "[0].name" -o tsv 2>/dev/null || true)"
  [ -z "${KV_NAME:-}" ] && return 0

  local KV_ID; KV_ID="$(az keyvault show -g "$RG" -n "$KV_NAME" --query id -o tsv 2>/dev/null || true)"
  [ -z "${KV_ID:-}" ] && return 0

  log "Cleaning conflicting KV role assignments (scope=$KV_NAME) if any..."
  # Officer (b86a8fe4-...cd7)
  local OFFICER_IDS; OFFICER_IDS="$(az role assignment list --scope "$KV_ID" \
    --query "[?principalId=='$ADMIN_OID' && ends_with(roleDefinitionId,'b86a8fe4-44ce-4948-aee5-eccb2c155cd7')].id" -o tsv 2>/dev/null || true)"
  [ -n "${OFFICER_IDS:-}" ] && az role assignment delete --ids $OFFICER_IDS || true

  # Function MI "Secrets User" (4633458b-...b69e6) — only if a function exists
  local FUNC_NAME; FUNC_NAME="$(az webapp list -g "$RG" --query "[?contains(kind,'functionapp')].name | [0]" -o tsv 2>/dev/null || true)"
  if [ -n "${FUNC_NAME:-}" ]; then
    local FUNC_MI; FUNC_MI="$(az webapp show -g "$RG" -n "$FUNC_NAME" --query identity.principalId -o tsv 2>/dev/null || true)"
    if [ -n "${FUNC_MI:-}" ]; then
      local SU_IDS; SU_IDS="$(az role assignment list --scope "$KV_ID" \
        --query "[?principalId=='$FUNC_MI' && ends_with(roleDefinitionId,'4633458b-17de-408a-b874-0445c86b69e6')].id" -o tsv 2>/dev/null || true)"
      [ -n "${SU_IDS:-}" ] && az role assignment delete --ids $SU_IDS || true
    fi
  fi
}

do_deploy() {
  if [ "$ENV" = "dev" ]; then clean_kv_ra_conflicts; fi

  log "Deploying $ENV → $RG (name: $DEPLOY_NAME) ..."
  local out rc
  set +e
  out="$(az deployment group create -g "$RG" -n "$DEPLOY_NAME" -f "$TEMPLATE" -p @$PARAM_JSON 2>&1)"
  rc=$?
  set -e
  if [ $rc -ne 0 ]; then
    err "Deployment failed:"
    err "$out"
    err "Inspect operations:"
    err "  az deployment operation group list -g $RG -n $DEPLOY_NAME -o table"
    exit $rc
  fi

  echo "$out" | jq -r '.properties.outputs' 2>/dev/null | sed 's/^/OUTPUTS: /' || true
}

get_output() {
  local key="$1"
  az deployment group show -g "$RG" -n "$DEPLOY_NAME" --query "properties.outputs.${key}.value" -o tsv 2>/dev/null || true
}

resolve_latest_deploy() {
  if ! az deployment group show -g "$RG" -n "$DEPLOY_NAME" >/dev/null 2>&1; then
    DEPLOY_NAME="$(az deployment group list -g "$RG" --query 'sort_by(@,&properties.timestamp)[-1].name' -o tsv)"
  fi
}

do_outputs() {
  resolve_latest_deploy
  log "Fetching outputs for deployment: $DEPLOY_NAME"
  az deployment group show -g "$RG" -n "$DEPLOY_NAME" --query properties.outputs -o jsonc
}

do_secrets() {
  resolve_latest_deploy
  [[ -n "${SECRETS_FILE:-}" ]] || { err "No -s secrets-file provided."; exit 2; }
  [[ -f "$SECRETS_FILE" ]]     || { err "Secrets file not found: $SECRETS_FILE"; exit 2; }
  # shellcheck disable=SC1090
  source "$SECRETS_FILE"
  : "${STRIPE_SECRET_KEY:?Missing STRIPE_SECRET_KEY in $SECRETS_FILE}"
  : "${STRIPE_PUBLISHABLE_KEY:?Missing STRIPE_PUBLISHABLE_KEY in $SECRETS_FILE}"
  : "${STRIPE_WEBHOOK_SECRET:?Missing STRIPE_WEBHOOK_SECRET in $SECRETS_FILE}"

  local KV_NAME; KV_NAME="$(get_output keyVaultName)"
  [[ -n "${KV_NAME:-}" && "$KV_NAME" != "not-created" ]] || { warn "Key Vault not found in outputs; skipping secrets."; return 0; }

  log "Pushing Stripe secrets to Key Vault: $KV_NAME"
  az keyvault secret set -n STRIPE-SECRET-KEY      --vault-name "$KV_NAME" --value "$STRIPE_SECRET_KEY" >/dev/null
  az keyvault secret set -n STRIPE-PUBLISHABLE-KEY --vault-name "$KV_NAME" --value "$STRIPE_PUBLISHABLE_KEY" >/dev/null
  az keyvault secret set -n STRIPE-WEBHOOK-SECRET  --vault-name "$KV_NAME" --value "$STRIPE_WEBHOOK_SECRET" >/dev/null
  log "Secrets updated."
}

do_restart() {
  resolve_latest_deploy
  local FUNC_NAME; FUNC_NAME="$(get_output functionAppName)"
  [[ -n "${FUNC_NAME:-}" && "$FUNC_NAME" != "not-created" ]] || { warn "Function App not present (createFunctionApp=false?). Skipping restart."; return 0; }
  log "Restarting Function App: $FUNC_NAME"
  az webapp restart -g "$RG" -n "$FUNC_NAME" >/dev/null || warn "Restart failed (permissions?)."
}

case "${ACTION}" in
  what-if)  do_whatif ;;
  deploy)   do_deploy ;;
  outputs)  do_outputs ;;
  secrets)  do_secrets ;;
  restart)  do_restart ;;
  all)
    do_whatif
    do_deploy
    if [[ -n "${SECRETS_FILE:-}" ]]; then
      do_secrets
      do_restart
    fi
  ;;
  *) usage ;;
esac

log "Done."
