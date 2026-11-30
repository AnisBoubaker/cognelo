# Activity IP controls

Course managers configure **IP addresses** in the shared activity-settings dialog, from course content or the activity report. The settings apply across all assigned sections, including standalone activities and compound Tests. Both switches default off. Save/Cancel and active-student confirmation use the ordinary settings workflow.

## Signal IP address changes

When enabled, core retains distinct verified addresses for the student enrollment and activity assignment. A Test or timed activity begins recording at its authorized attempt start. Untimed work can record from its ordinary activity entry. Requests during an active attempt can add addresses, including question navigation, response saves and final submission. Completed-history reads and staff Student view are read-only. Expired answering attempts stop adding addresses.

The Student results page uses the existing unauthorized-assistance warning when more than one address was observed. It works before a grade exists and for completed work, across activity types and assessment modes. The tooltip states the number of addresses. The existing live progress feed carries an opaque signal revision, which refreshes the grade rows when the IP warning changes. Detection is activity/section/student scoped across attempts. IPv4-mapped IPv6 addresses share the canonical IPv4 identity, and equivalent IPv6 spellings share one identity.

The warning is derived from the current saved switch. Turning it off stops collection and hides this automatic signal immediately, including on finished activities. Retained observations can support the signal again when re-enabled. Existing explicit teacher flag decisions retain their independent audited lifecycle.

Raw addresses stay in private core storage. The flag DTO contains a count; learner responses, feedback, model evidence and exports contain no observations. Teacher reads enforce the same course/section grading permission as other evaluation flags. See [teacher evaluation flags](EVALUATION_FLAGS.md).

## Limit access to IP address ranges

Enable the checkbox and enter IPv4 or IPv6 CIDRs, with one range per line. Commas, semicolons and whitespace also separate entries. For example, `192.0.2.0/24` permits that IPv4 subnet and `2001:db8::/32` permits that IPv6 subnet. An individual address becomes `/32` or `/128`. Mixed-family lists use the union of their ranges.

The server validates prefixes, addresses and nonempty enabled lists. A new core attempt starts only from an allowed address. Untimed activity entry enforces the same condition when it starts work immediately. A rejected start returns a localized explanation and creates no attempt. Started attempts can resume under their existing timing rules; their address changes still contribute to enabled monitoring. Host-owned automatic finalization of already saved work uses the existing trusted completion path.

This policy uses the current settings at each new start. General, section, team and student timing/attempt rules keep their existing precedence. IP policy is General-only and remains editable after submission. Unchecking access restrictions retains the saved range list for later use.

## Trusted request address

The request boundary accepts `X-Cognelo-Client-IP` only with the existing `AUTH_TRUST_PROXY=true` setting behind an exclusive reverse proxy that overwrites the header. It ignores caller-supplied forwarding chains. Configure the protected listener and Apache header as shown in [deployment setup](DEPLOYMENT_UBUNTU_APACHE.md). An unknown address cannot start a restricted attempt. Unknown addresses produce no observations.

## Persistence and upgrade

`Activity.metadata.allGroupsAssignment.ipPolicy` stores `signalChanges`, `restrictAccess` and `allowedRanges`. Omitted settings from older clients retain the saved policy. No section/exception override is added.

`ActivityIpObservation` stores assignment/enrollment identity, canonical address and first-observed UTC time. Its unique key prevents duplicate addresses under retries or concurrent polling. Assignment and enrollment deletion cascade their observations. Activity copies begin with independent assignment state and no observation history.

Apply `202611300001_activity_ip_observations` with `npm run db:migrate:all`, regenerate Prisma clients and restart the API. The additive table starts empty and existing academic records stay intact. No new environment variable is introduced. Verify the existing trusted-proxy configuration before enabling these controls.

## Verification

Contract/core tests cover address normalization, mapped-address equivalence, CIDR boundaries, separate address families, trusted-source selection, rejected starts, completed-history reads and live detection settings. `tests/e2e/activity-ip.spec.ts` exercises the settings dialog, invalid entries, IPv4/IPv6 Test starts, teacher-only signals during work, disabling after submission and a standalone timed start error with real local APIs. Browser fixtures provide synthetic trusted addresses only to the isolated local API.
