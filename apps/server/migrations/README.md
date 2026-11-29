# Alert chart identity deployment and integration

The optional `layoutId` and `chartId` pair identifies a chart within a saved server layout owned by the authenticated user. Both are required together at creation and are immutable. The server verifies layout ownership at creation and again at Pine trigger time; it compares both IDs, not chart ID alone. Chart membership and execution context are not proven by this API. This change does not connect background delivery.

## Deployment

Before deploying the updated server against an existing PostgreSQL database, apply `20261126_alert_chart_identity.sql` using the deployment's normal migration procedure. The new server selects both columns, so it cannot run against the old schema until the migration has succeeded. The additive migration leaves existing rows intact with both fields NULL and enforces paired, non-empty identities. It is safe to re-run. No migration was run as part of this change. Existing unscoped Pine rules retain the legacy trigger contract; a scoped event never matches an unscoped rule. They must not be assigned a chart by guessing from a pane ID. Keep their legacy behavior or explicitly recreate them with a verified identity.

## Future client integration

Only send the pair for a server-saved layout with a stable server `savedLayoutId` and persistent chart ID. Unsaved and local-only workspaces have no verified server layout identity. Preserve the pair through save/load, cloning, and chart lifecycle; distinguish cloned layouts even if pane IDs repeat. Before any background delivery, bind each evaluation to the authenticated user and current layout/chart execution frame and invalidate stale work on layout switches, deletion, or identity changes. Establish and verify chart membership in the saved layout and define behavior when charts are removed. Trigger requests are authenticated client claims, not proof that a Pine event came from a trusted runtime. Resolve delivery deduplication and reconnect/retry behavior before enabling background delivery. Existing Web local background alert behavior remains separate.
