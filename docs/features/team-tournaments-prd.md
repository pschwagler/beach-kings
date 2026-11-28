# Fixed Team Tournaments Product Requirements

- **Status:** MVP implemented; broader release proposals remain draft.
- **Updated:** November 26, 2026
- **Audience:** Product, design and engineering
- **Scope:** One-day, fixed-partner beach volleyball tournaments in the mobile app

This branch implements the **Internal pilot** column below: an organizer-entered field of 4–10 teams, 1–3 play areas and one- or two-game pool matchups through final results. The public-v1 and later columns describe subsequent increments, not capabilities claimed complete in this branch.

## Approved setup and live-scoring refinement

The app estimates schedule duration from the game format and assigns referee duties alongside playing assignments.

- **Creation:** show weekdays, use “Location Name” and “Court Setup,” and name default courts “Court 1,” etc. A map pin is optional and can be set through address search, map taps or dragging. Selecting an existing Court is a prefill; an event-specific pin never edits the Court catalog. Arrival notes are player-facing and editable throughout the event.
- **Teams and seeding:** add complete teams through existing player search or guest entry. Creation still requires 4–10 teams. After creation, offer separate drag-and-drop seeding with Skip retaining entry order. Organizers can revisit seeding through Teams before Start; reseeding preserves team identities.
- **Formats and estimates.** A pool matchup contains one or two games. Both teams play both scheduled games in the two-game format. A split gives each team one win and one loss. The schedule reserves one court, start time, referee assignment and warmup for the matchup, plus playing time for both games. Playoffs use one game to determine who advances. Best-of-three is deferred. If introduced later, it counts as one match win or loss.
- **Referee teams:** new events default to one nonplaying tournament team refereeing every match, including the final. Account for these duties when scheduling and show them alongside playing assignments. Organizers can reassign to another conflict-free team. The event-wide switch can be changed before Start and is locked afterward in both directions. Ref-on matches require a tournament ref team; an eliminated team may still have a duty. Assignment does not require app acceptance or create a check-in prerequisite.
- **Organizer actions:** Start is prominent above the event tabs, with actionable blockers. On Today, the organizer sees phase progress and can open Manage tournament. A playing organizer also sees personal playing and refereeing assignments. Stage formats and the refereeing switch freeze at Start. Publishing subsequent phases remains an explicit organizer decision; arriving results do not slide published times automatically.
- **Match details:** fixtures show both teams, scores, court/time, rules and ref team, with Enter/Edit score and Keep score actions. Reuse existing fixed-roster scoreboard and numpad presentation; keep tournament persistence separate from pickup-game CRUD.
- **Live scoring:** involved players, assigned referees and the organizer are eligible. One device controls each game at a time; any eligible person can explicitly take over after a warning. Points are provisional until Finish confirms a valid result. Live points are visible in mobile and shared read-only web views and never independently affect standings, history or ratings.
- **Connection recovery:** continue locally offline with an Unsynced label; viewers see the last synchronized points. Drafts are private to the account/device/fixture/game. On reconnect, read the server snapshot before explicit reconciliation; a stale controller cannot replay over a takeover or finalized result. Finishing requires a connection.
- **Compatibility:** existing tournaments retain their published schedules and rules. Applying the new schedule is an explicit pre-start edit or reseeding action. Broader signup, best-of-three, downstream correction recovery, and new messaging systems remain separate increments.

## Product decision

Beach League should help a player run a small, credible tournament from the same app they already use for games. The first useful release is an **organizer-run tournament with a known field**: enter teams, publish a feasible schedule, record results, review the playoff bracket before starting it, and show every team's final placement. This tests the core day-of experience without making registration, messaging, and guest identity prerequisites for finishing an event.

The fuller tournament wireframes remain the direction for self-service signups and richer operations. They are not a single-release checklist. This PRD proposes a narrower shipping sequence; its open decisions need agreement before the public release is called complete.

## Users and jobs

| Person | Job |
| --- | --- |
| Organizer | Build a workable day, know which result or decision is needed next, recover from a no-show, and publish final results. |
| Player | Find their team, arrival instructions, next match and play area; enter their score; follow standings and playoffs. |
| Spectator | Follow the same current schedule, results, bracket and placements without management controls. |

A guest is a player the organizer enters by name when that person does not use Beach League. The organizer must be able to run the event without requiring that guest to install the app or claim a profile. A guest name is never sufficient to merge identities or award a rating.

## Recommended release boundary

| Capability | Internal pilot | First public v1 | Later |
| --- | --- | --- | --- |
| Field | Organizer enters 4–10 complete two-player teams, using existing players or guest names. | Same known-field model, hardened through real pilot events. | Self-service partner signup, capacity/waitlist, larger fields and divisions. |
| Event setup | One-day event, arrival notes, existing Court or beach name/address/pin, 1–3 named play areas. | Review before publishing; safe edit or cancel path before play. | Save/resume signup draft, multi-day events, payments and waivers. |
| Competition | One pool and a final for 4–5 teams; two pools, semifinals and a final for 6–10. One or two games per pool matchup and a single-game playoff. The organizer starts playoffs after reviewing the matchups. Semifinal winners advance automatically. | Same competition rules. | Best-of-three, best-of-five, double elimination, arbitrary formats, KOB/QOB builder. |
| Day-of | Published schedule, personal playing/referee duties, pool standings, bracket states, final score entry and provisional live points, organizer forfeit/correction, final placements. | Downstream-safe score corrections, useful error recovery, and clear public read-only state. | Optional team check-in, schedule-change notifications and richer communications. |
| Access | Signed-in organizer and players in the mobile app; organizer may enter results for guests. | Read-only link access with an explicit visibility choice. | Invitation acceptance, scoped guest web access, and more granular staff roles. |

Public v1 stays an organizer-run tournament. Self-service signup is a separate product increment, because a partial signup system without reliable incomplete-invitation, full-field and withdrawal behavior would be worse than organizer entry. Keep ordinary fixed teams unlabeled; reserve a KOB/QOB badge for that separate format. Do not add custom team names, a third-place match, or a consolation bracket to this release.

## Tournament lifecycle

1. **Prepare:** The organizer enters the event, location, arrival instructions, named play areas and complete teams. The app shows the pool/final shape, match count and expected end based on scheduled slots. A team is identified by its two players and both avatars.
2. **Ready:** The organizer reviews the roster and schedule. Merely opening a tab or viewing the bracket changes nothing. Starting the tournament is an explicit action.
3. **Pool play:** Scheduled results may be entered by involved players, assigned referees or the organizer. Live points stay provisional until explicitly confirmed. A no-show is resolved by the organizer without inventing set scores or a ranked game. Standings show record and point difference; each pool links to its matches and clearly says whether all results are in.
4. **Pool review:** Once every pool match is played or resolved, the organizer reviews the named matchups and starts playoffs from the bracket preview. A tie blocks playoffs only when a qualifying place or seed is undecided. Teams below the cutoff can share a place.
5. **Playoffs:** The bracket shows waiting, semifinal, championship and completed states. Each semifinal winner advances automatically. Once both winners are known the championship appears in the bracket and schedule. The final result or explicit administrative resolution is required before completion.
6. **Complete:** The event shows final results and a numeric placement for every team. Elimination losers share the highest place they reached (`1, 2, 3, 3, 5, 5, ...`). No third-place game is generated. The same real games appear once in player history and ratings when all participants are eligible.

For the later signup increment, registration is a separate lifecycle before **Ready**: publish signup page → form complete teams → close signups → review field → publish schedule. “Registered,” “checked in,” and “played” must never be treated as the same state. Check-in is optional and cannot block the organizer from continuing.

## Functional requirements for the first slice

**T1 Event creation.** An organizer can create exactly one competition per event with 4–10 fixed teams. Each team has two distinct people; a person cannot occupy two teams. Existing players are selected through Beach League's normal player search. Guest entry records a distinct placeholder without claiming an account. The event captures name, date/start, beach or Court, optional address/pin, arrival notes and 1–3 named play areas. The app displays start and expected finish without an “Approx.” label.

**T2 Feasible schedule.** The app assigns every pool match a time slot and play area, with no team or play area double-booked in a slot. The organizer can review the generated field and estimated duration before starting. A 4–5-team field uses one round-robin pool and a top-two final; a 6–10-team field uses two pools and a four-team playoff. The app states the actual minimum pool matches per team rather than promising a universal guarantee.

**T3 One event view.** Today, Schedule, Standings, Bracket and Teams retain the same event and current phase. Today prioritizes the next relevant match for a player and the next blocking action for an organizer. The overview includes start, expected finish, location and organizer-authored arrival details. Teams and fixtures use player names, not team names; team rows show both player avatars.

**T4 Results and advancement.** Each scheduled matchup appears once in Schedule and My Schedule. Its detail shows Game 1 and Game 2 when two games are scheduled. Each game has its own result, scorer and live scoreboard. A completed game immediately contributes to pool standings. Both games must be resolved to complete the matchup. Repeated saves cannot create duplicate games. Starting playoffs locks pool results. The organizer can correct a semifinal with a reason until scorekeeping starts on the championship or its result is recorded. A changed semifinal winner updates the championship matchup. The organizer publishes final placements after the championship is resolved.

**T5 No-show recovery.** The organizer can award the remaining unplayed games in a fixture by forfeit with a reason. It counts for progression but has no synthetic points or ranked game. An affected player must be able to see that the fixture was resolved as a forfeit. Played results remain historical facts if another match is later forfeited.

**T6 Final results and ratings.** Each team receives a final placement. Each played game in a tournament fixture creates one canonical Beach League game and enters history and ratings exactly once when eligible. Guest-placeholder games remain visible in tournament results but do not silently become rated games; claiming a guest profile must use a verified identity path, never a name match.

**T7 Access and resilience.** Only the organizer may start/advance/complete the event, resolve forfeits or correct published scores. Involved players and assigned referees may submit an unplayed scheduled result. Spectators can read but not mutate. Loading, offline failure and duplicate taps must have clear outcomes. Refreshing or reopening a screen must not advance the event or lose a recorded result.

## Public v1 completion requirements

**P1 Game formats.** The pilot supports fixed one- and two-game pool matchups and single-game elimination. Retain each game’s individual result when sharing, correcting scores and publishing final placements.

**P2 Safe corrections.** A correction that could change qualifiers, published opponents, already-played games, placements or ratings shows its impact and requires an explicit organizer decision. It never silently rewrites a downstream played game. The app must provide a recovery path for a missing result, accidental tap or failed network save.

**P3 Sharing.** The organizer chooses whether a read-only event is public/discoverable or unlisted/link-only. Spectators see the current phase, schedules, standings, bracket and final placements without controls. A link to the public event never carries a participant credential.

## Later signup and operations requirements

**L1 Team signup.** A player uses existing search to invite a partner. An incomplete invitation does not reserve a place. A completed team receives a spot while capacity remains; if waitlisting is offered, its order and promotion policy are explicit. The organizer can register or confirm a team on participants' behalf, with actor and time recorded. Before publication a team may unregister; afterward it withdraws and the organizer reviews affected fixtures. A special partner-replacement workflow is unnecessary initially.

**L2 Guest access.** An emailed, scoped, expiring link can open a web view for a reachable guest to confirm participation, see their schedule and, if enabled, enter a result. A guest without email remains organizer-managed. A public event URL must never contain a personal access token. The web view uses the site's normal Navbar.

**L3 Day-of changes.** Optional check-in may be recorded by either teammate or the organizer, with actor and time. Missing check-in does not block play. An organizer's published time, play-area or matchup change shows who is affected and triggers a reliable notification path; app users use existing notifications. Essential guest communication needs an agreed email or organizer-contact fallback.

## Success and release checks

The internal pilot is ready when an organizer can complete a real 4-team and 8-team event through ordinary app navigation, including one no-show and one safe score correction, without database repair. The eight-team example must schedule 12 pool games, two semifinals and one final without simultaneous team or play-area conflicts. A signed-in player can find their next match and submit a score; a spectator can follow the same event without controls. The final placement and player-history records must match the canonical game data.

For public v1, add scenario tests for each supported set format, a correction after qualifiers are published, public versus unlisted sharing, and ordinary offline/retry behavior. For the later signup release, test invitation completion, a full field, unregister versus withdrawal, an offline or expired guest link, organizer check-in, and changed-schedule notifications. Track events created, started and completed; time from field-ready to start; manual corrections/forfeits; and support interventions. Real pilot events should determine numerical adoption targets.

## Decisions needed before public release

| Decision | Recommendation | Why it matters |
| --- | --- | --- |
| What counts as “v1”? | Ship an organizer-entered pilot first; make public v1 the same core with multi-set rules, safe corrections and sharing. Defer self-service registration. | The full wireframe surface is too large to validate as one release. |
| Pool tiebreaks | Publish the precise order: game-winning percentage, two-way head-to-head, then appropriate set/point criteria. For a qualifying tie, record the courtside decision or draw the required seeds once on the server. Two teams can flip a coin. A larger group draws only as many teams as there are open seeds. Show the method and the selected teams in standings. A coin flip locks the awarded playoff place or seed. The organizer cannot reroll, replace the winner, or change the underlying tie through a score correction. A replay shows the saved result. Never use initial seed as an invisible final tiebreak. | Qualification must be explainable; a split head-to-head leaves the teams tied on that criterion. |
| Who may enter a score? | Involved players, assigned referees and the organizer may keep or submit score. Any eligible person can explicitly take over from another device. | Keeps courtside coverage practical while excluding unrelated players. |
| Corrections after advancement | Require an impact preview and an explicit organizer decision; do not automatically rewrite already-played playoff games. | A “simple” score edit can change opponents, placements and ratings. |
| Guest games and ratings | Preserve the existing placeholder rule: tournament result counts, rating waits until identity is verified. | Keeps results truthful without awarding rating to an unclaimed person. |
| When is the event visible? | In the pilot, share deliberately after organizer review. Public v1 adds an explicit publication state; starting play is a separate action. | Creating an event should not accidentally expose an unfinished field or schedule. |
| Public visibility | Decide whether the pilot's read-only link may be indexed/discovered or is link-only. | During the private pilot the feature flag restricts shared links to eligible accounts. |
| Check-in and referee duties | Check-in remains deferred; team referee scheduling is included in the current refinement and defaults on. | Refereeing changes feasible concurrency and remains relevant after elimination. |

## Explicit non-goals

No payments, waivers, sanctioning, divisions, multi-day scheduling, team names, third-place match, consolation bracket, double elimination, live clock adjustment, opponent approval workflow or new chat system in this slice. Existing KOB/QOB events remain a distinct format and route.
