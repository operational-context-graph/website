#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 SAP SE or an SAP affiliate company and Operational Context Graph contributors
# SPDX-License-Identifier: Apache-2.0
#
# Split the `main-general` ruleset so the Renovate approval bot
# (`renovate-approve`, app id 7394) can satisfy PR review on its own, enabling
# fully unattended automerge of minor/patch dependency PRs.
#
# WHAT IT DOES
#   1. Moves the entire `pull_request` rule out of `main-general` into a new
#      ruleset `main-renovate-review`, whose ONLY bypass actor is
#      `renovate-approve` (Integration 7394, bypass_mode always).
#   2. Leaves `main-general` with required_status_checks, linear history,
#      deletion and non_fast_forward, bypass list empty, so those apply to
#      EVERYONE including both Renovate apps.
#
# NET EFFECT
#   - Humans: full PR review (code-owner, last-push, thread resolution, 1
#     approval) via `main-renovate-review`, plus all `main-general` rules.
#   - `renovate` (app 2740): opens/pushes, never approves, bypasses nothing.
#   - `renovate-approve` (app 7394): its approval satisfies the single required
#     review in no-review-bypassed form and is NOT dismissed on rebase, because
#     it bypasses `main-renovate-review`. Still bound by `main-general`
#     (status checks MUST pass).
#
# RISKS (accept before running)
#   - Bypass cannot distinguish update type. "Minor/patch only" is enforced
#     solely by `:automergeMinor` in renovate.json. Keep /renovate.json
#     human-owned in CODEOWNERS so Renovate cannot widen its own automerge.
#   - With review bypassed for the bot, required status checks are the only
#     gate on an unattended merge. Keep that check list meaningful.
#
# REQUIREMENTS
#   - gh authenticated against github.com with `admin:org` scope (ruleset
#     bypass actors of type Integration need it). Check: `gh auth status`.
#     Add scope: `gh auth refresh -h github.com -s admin:org`.
#
# USAGE
#   Dry run (prints payloads, changes nothing):   ./renovate-ruleset-split.sh
#   Apply:                                         ./renovate-ruleset-split.sh --apply

set -euo pipefail

REPO="operational-context-graph/website"
GENERAL_RULESET_ID="21562504"
NEW_RULESET_NAME="main-renovate-review"
RENOVATE_APPROVE_APP_ID="7394"
APPLY="${1:-}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

echo ">> Fetching live ruleset ${GENERAL_RULESET_ID} from ${REPO}"
gh api "repos/${REPO}/rulesets/${GENERAL_RULESET_ID}" > "${work}/live.json"

# Build both payloads from the live ruleset so nothing is transcribed by hand.
node - "$work" "$RENOVATE_APPROVE_APP_ID" "$NEW_RULESET_NAME" <<'NODE'
const fs = require("fs");
const [workDir, appId, newName] = process.argv.slice(2);
const live = JSON.parse(fs.readFileSync(`${workDir}/live.json`, "utf8"));

const prRule = live.rules.find(r => r.type === "pull_request");
if (!prRule) throw new Error("no pull_request rule found in live ruleset");

// 1. main-general WITHOUT the pull_request rule. Strip null integration_id
//    from status checks (PUT rejects null). Keep bypass_actors empty.
const generalRules = live.rules
  .filter(r => r.type !== "pull_request")
  .map(r => {
    if (r.type === "required_status_checks") {
      const p = r.parameters;
      p.required_status_checks = p.required_status_checks.map(c =>
        c.integration_id == null ? { context: c.context } : c);
    }
    return r;
  });

const generalBody = {
  name: live.name,
  enforcement: live.enforcement,
  conditions: live.conditions,
  rules: generalRules,
  bypass_actors: [],
};

// 2. new ruleset with ONLY the pull_request rule, bypassed by renovate-approve.
const newBody = {
  name: newName,
  target: "branch",
  enforcement: "active",
  conditions: live.conditions,
  rules: [prRule],
  bypass_actors: [
    {
      actor_id: Number(appId),
      actor_type: "Integration",
      bypass_mode: "always",
    },
  ],
};

fs.writeFileSync(`${workDir}/general-put.json`, JSON.stringify(generalBody, null, 2));
fs.writeFileSync(`${workDir}/new-post.json`, JSON.stringify(newBody, null, 2));
console.log(">> Payload: PUT main-general (pull_request rule removed)");
console.log(`   remaining rules: ${generalRules.map(r => r.type).join(", ")}`);
console.log(">> Payload: POST main-renovate-review (pull_request rule, bypass renovate-approve)");
NODE

echo
echo "=== PUT ${GENERAL_RULESET_ID} (main-general) ==="
cat "${work}/general-put.json"
echo
echo "=== POST new ruleset (${NEW_RULESET_NAME}) ==="
cat "${work}/new-post.json"
echo

if [ "$APPLY" != "--apply" ]; then
  echo ">> DRY RUN. Re-run with --apply to execute. Nothing changed."
  exit 0
fi

echo ">> Creating ${NEW_RULESET_NAME} FIRST (so review coverage is never dropped)"
gh api -X POST "repos/${REPO}/rulesets" --input "${work}/new-post.json" > "${work}/new-result.json"
new_id="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).id)' "${work}/new-result.json")"
echo "   created ruleset id ${new_id}"

echo ">> Updating main-general to drop the now-duplicated pull_request rule"
gh api -X PUT "repos/${REPO}/rulesets/${GENERAL_RULESET_ID}" --input "${work}/general-put.json" > /dev/null
echo "   updated"

echo
echo ">> Done. Verify:"
echo "   gh api repos/${REPO}/rulesets/${new_id} --jq '{name,bypass_actors,rules:[.rules[].type]}'"
echo "   gh api repos/${REPO}/rulesets/${GENERAL_RULESET_ID} --jq '{name,bypass_actors,rules:[.rules[].type]}'"
