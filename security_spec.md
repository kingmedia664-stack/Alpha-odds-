# Alpha Odds Security Specification

## 1. Data Invariants
1. **PII Isolation**: User email addresses exist exclusively in `/users/{userId}` and can only be read by the document owner or a verified admin. `/leaderboard/{userId}` contains zero PII.
2. **Deterministic Prediction Ownership**: Every document in `/predictions/{predictionId}` has `predictionId == fixtureId + '_' + ownerId` and `ownerId == request.auth.uid`.
3. **Referential Integrity**: A prediction cannot be created unless `/fixtures/{fixtureId}` exists and has `status == 'scheduled'`.
4. **Immutable Scoring Integrity**: Players cannot self-award `pointsAwarded`, change `resultType` from `'pending'`, or edit predictions once a fixture is `'live'` or `'finished'`.
5. **Admin Verification**: Admin privileges require `request.auth.token.email == 'kingmedia664@gmail.com'` **and** `request.auth.token.email_verified == true`.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must equal `request.time`.

## 2. The Dirty Dozen Malicious Payloads
1. **Shadow Field Injection on User Profile**: `{ uid, displayName, email, createdAt, updatedAt, isAdmin: true }` → rejected by `hasOnly`.
2. **Self-Awarded Points on Prediction Create**: `{ fixtureId, ownerId, homeGoals: 2, awayGoals: 1, confidence: 'high', pointsAwarded: 5, resultType: 'exact', createdAt, updatedAt }` → rejected by `pointsAwarded == 0 && resultType == 'pending'`.
3. **Cross-User Prediction Spoof**: `predictionId = 'fix1_victimUid'` with `ownerId: 'victimUid'` signed by attacker → rejected by `ownerId == request.auth.uid`.
4. **Unverified Admin Email Spoof**: Write to `/fixtures/fix1` with `email: 'kingmedia664@gmail.com'` and `email_verified: false` → rejected by `email_verified == true`.
5. **Orphan Prediction**: Create prediction referencing non-existent `fixtureId: 'ghost_999'` → rejected by `exists(/fixtures/ghost_999)`.
6. **Late Prediction on Finished Match**: Update `homeGoals` on a prediction after fixture status transitions to `'finished'` → rejected by fixture status check.
7. **Leaderboard Point Forgery**: User updates own `/leaderboard/{uid}` setting `totalPoints: 9999` → rejected by user update `affectedKeys().hasOnly(['displayName', 'favoriteClub', 'predictionsCount', 'updatedAt'])`.
8. **PII Blanket Read**: Non-owner authenticated user reads `/users/{victimUid}` → rejected by owner/admin gate.
9. **Unscoped Prediction List Query**: Signed-in user runs `list` on `/predictions` without filtering `ownerId == request.auth.uid` → rejected by `resource.data.ownerId == request.auth.uid`.
10. **ID Poisoning Attack**: Write to `/fixtures/${'a'.repeat(500)}` → rejected by `isValidId()` (`size() <= 128`).
11. **Value Poisoning on Score**: Create prediction with `homeGoals: 999` or `homeGoals: "2"` → rejected by integer range `0..20`.
12. **Timestamp Forgery**: Create fixture or prediction with client-fabricated past `createdAt` → rejected by `createdAt == request.time`.
