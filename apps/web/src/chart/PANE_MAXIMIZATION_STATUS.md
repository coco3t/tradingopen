# Study pane maximization status

Study-pane maximization and independent per-study value-axis scaling are now implemented in the pure pane-state and scale modules (`pane-canvas-layout.ts`, `study-value-scale.ts`, and `rust-pane-api.ts`) and ready for canvas integration.

## Implemented capabilities

- **Study pane maximize / restore (`pane-canvas-layout.ts`)**:
  - `setCanvasPaneMaximized` and `toggleCanvasPaneMaximized` support both the main pane and any active study pane.
  - `restoreCanvasPaneLayout` preserves persisted study-pane maximization when the study pane exists in the restored layout.
  - `reconcileMaximizedPane` and `syncIndicatorPanes` safely clear `maximizedId` if the maximized study is removed or hidden.
  - `handlePaneEscape` restores any maximized pane (main or study) on Escape.
- **Independent study value-axis scaling (`study-value-scale.ts`, `rust-pane-api.ts`)**:
  - Per-study-pane `StudyValueScaleState` (`autoScale`, `manualMin`, `manualMax`) stored in `StudyValueScaleMap`, completely isolated from the main chart price scale.
  - `beginStudyScaleDrag` / `updateStudyScaleDrag` implement drift-free anchored vertical drag scaling for a single study pane.
  - `resetStudyValueScale` restores auto-scale for a single study pane (e.g. on double-click of that study's value axis).
  - `resolveStudyValueScale` resolves either manual bounds or auto-fitted bounds with bidirectional `valueToY` / `yToValue`.
  - `createRustPaneApi` optionally delegates `isStudyAutoScale`, `setStudyAutoScale`, and `setStudyPriceRange` per study pane.
- **Pane-aware crosshair & input routing (previous increments)**:
  - Main-price drawing placement and hit testing remain confined to the main plot.
  - Study hover, single-pointer pan, and wheel pan/zoom use the explicit source-time chart-type allowlist (`0–3, 8–10, 12–16, 19, 21`).

## Remaining boundaries

- Wiring the new study maximize/restore controls and study value-axis drag/double-click gestures into `RustChartCanvas.tsx` (owned by `@web-integrator`).
- Browser integration verification across multiple panes, DPR 1/1.25/2, reload, resize, and switching maximized panes.
- Indexed chart types (`4–7`) remain excluded from source-time study synchronization; multi-touch pinch zoom remains unimplemented.
