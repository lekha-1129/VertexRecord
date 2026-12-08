# Floating Recording Toolbar — Implementation

- **Component:** `frontend/src/components/FloatingToolbar.jsx`
- **Design:** Dark translucent glassmorphism (`bg-slate-950/80 backdrop-blur-xl`), Framer Motion animations, draggable via `GripVertical` handle within viewport bounds, position persisted in `localStorage` (`vc_toolbar_pos`).
- **Collapsible:** Expands on hover/tap/focus; collapses to a compact recording indicator + timer pill 280ms after pointer leave.
- **Controls:** Pause/Resume, Save Till This Point, Screenshot (PNG), Camera visibility toggle, and End Recording (with confirmation modal).
- **Browser Limitation:** As a web application, the floating toolbar floats over the VertexRecord browser viewport; browsers do not allow web pages to draw always-on-top overlays above external desktop applications.
