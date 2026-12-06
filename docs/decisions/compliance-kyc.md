# Compliance & KYC

Scope: age, KYC and geolocation gates; jurisdiction list.

- **Gates are enforced on the server, inside `create_match` / `join_match` / withdrawal.** Hiding a button in the UI is not a gate. The hooks are marked `TODO(Phase 3)` in `0001_core.sql`. (initial commit)
- **No spectator staking, ever.** Only the two players pay in. This is the product's core legal position, so any change needs legal review first.
