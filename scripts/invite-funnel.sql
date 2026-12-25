-- Run with psql -f scripts/invite-funnel.sql against a read-only connection.
-- Count distinct invites, grouped by first observed platform. Leave 24 hours
-- for conversion. A later claim removes an invite from the drop-off counts.
-- Client milestones are best effort. Email verification is a subset of auth.
-- Signed-in recipients can claim without starting a new auth flow.
SELECT opened_on AS first_platform,
       count(*) AS opened,
       count(auth_started_at) AS started_auth,
       count(authenticated_at) AS authenticated,
       count(email_verified_at) AS verified_email,
       count(claimed_at) AS claimed,
       round(100.0 * count(claimed_at) / count(*), 1) AS claim_percent,
       count(*) FILTER (WHERE claimed_at IS NULL AND auth_started_at IS NULL) AS no_auth_or_claim,
       count(*) FILTER (WHERE claimed_at IS NULL AND auth_started_at IS NOT NULL
                        AND authenticated_at IS NULL) AS stopped_during_auth,
       count(*) FILTER (WHERE claimed_at IS NULL AND authenticated_at IS NOT NULL) AS stopped_after_auth
FROM player_invites
WHERE opened_at >= now() - interval '31 days' AND opened_at < now() - interval '1 day'
GROUP BY opened_on
ORDER BY opened_on;
