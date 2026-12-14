#!/bin/bash
# Copies the app's public settings from .env.local to Expo's servers, so
# cloud builds have them (.env.local isn't uploaded with the build).
# Run from the dailyreminders folder:  bash scripts/eas-env.sh
set -e
cd "$(dirname "$0")/.."
set -a; source .env.local; set +a
TERMS="https://condorllc.org/assets/dailypulse/terms.html"
PRIVACY="https://condorllc.org/assets/dailypulse/privacy.html"
# One page that sends people to TestFlight or Google Play testing (later, the stores).
DOWNLOAD="https://condorllc.org/assets/dailypulse/get.html"
for ENV in preview production; do
  for PAIR in \
    "EXPO_PUBLIC_SUPABASE_URL=$EXPO_PUBLIC_SUPABASE_URL" \
    "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY" \
    "EXPO_PUBLIC_TERMS_URL=$TERMS" \
    "EXPO_PUBLIC_PRIVACY_URL=$PRIVACY" \
    "EXPO_PUBLIC_DOWNLOAD_URL=$DOWNLOAD" \
    "EXPO_PUBLIC_REVIEW_EMAIL=${EXPO_PUBLIC_REVIEW_EMAIL:-}" \
    "EXPO_PUBLIC_REVENUECAT_APPLE_KEY=${EXPO_PUBLIC_REVENUECAT_APPLE_KEY:-}" \
    "EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY=${EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY:-}"; do
    NAME="${PAIR%%=*}"; VALUE="${PAIR#*=}"
    # Skip settings that aren't filled in yet (review email, RevenueCat keys).
    [ -z "$VALUE" ] && continue
    npx eas-cli@latest env:set --name "$NAME" --value "$VALUE" \
      --environment "$ENV" --visibility plaintext --non-interactive
  done
done
echo "Done. Expo now has the app settings for preview and production builds."
