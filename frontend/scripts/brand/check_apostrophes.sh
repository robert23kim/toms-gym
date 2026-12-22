#!/usr/bin/env bash
# Lists straight apostrophes left in user-visible copy; exits 1 when any remain.
set -u
cd "$(dirname "$0")/../.."
pat="[A-Za-z}]'(s|t|ll|re|ve|d|m)\b|&apos;"
excluded="^[^:]*(src/(lib/recount\.ts|components/recount/|components/InAppRecorder\.tsx|lib/inAppRecorder\.ts)[^:]*|[Bb]owl[^:]*|[Gg]olf[^:]*|__tests__/[^:]*|\.test\.[^:]*|__fixtures__/[^:]*):|^src/lib/prompts\.ts:[0-9]+:.*id: \"bowl-snap\""
out=$(mktemp)
comment="^[^:]+:[0-9]+:[[:space:]]*(//|\*|/\*|\{/\*|#)"
{
  grep -rnE "$pat" src --include='*.ts' --include='*.tsx'
  grep -nE "$pat" index.html public/manifest.json capacitor.config.ts
  grep -nE "\\\\'" android/app/src/main/res/values/strings.xml | sed 's|^|android/app/src/main/res/values/strings.xml:|'
  ( cd ../backend && grep -nE "$pat" toms_gym/routes/short_link_routes.py toms_gym/integrations/og_card.py | grep -E " or \"" | sed 's|^|../backend/|' )
} | grep -vE "$excluded" | grep -vE "$comment" | perl -ne '($t)=/^[^:]+:\d+:(.*)$/; $t=~s{\s//\s.*$}{}; print if $t=~/[A-Za-z}]\x27(s|t|ll|re|ve|d|m)\b|&apos;|\\\x27/' > "$out" || true
n=$(wc -l < "$out" | tr -d ' ')
cat "$out"
rm -f "$out"
echo "straight apostrophes in visible copy: $n"
[ "$n" -eq 0 ]
