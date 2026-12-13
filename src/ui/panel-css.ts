// Side panel styles. Uses the tokens from tokens.ts (var(--sv-*)).
import { TOKENS, tokenCss } from './tokens.ts';

export const PANEL_CSS = `
${tokenCss('.svp')}
.svp { position:relative; display:flex; flex-direction:column; height:100%; min-height:0; background:var(--sv-bg); color:var(--sv-text);
  font:13px/1.45 ${TOKENS.font}; -webkit-font-smoothing:antialiased; }
.svp *, .svp *::before, .svp *::after { box-sizing:border-box; }
.svp button, .svp input { font:inherit; color:inherit; }
.svp button { cursor:pointer; }
.svp :focus-visible { outline:2px solid var(--sv-focus); outline-offset:2px; }
.svp [hidden] { display:none !important; }

/* Header */
.svp-head { flex:none; display:flex; align-items:center; gap:12px; padding:12px 14px 10px; border-bottom:1px solid var(--sv-border); }
.svp-head-text { flex:1; min-width:0; }
.svp-share { flex:none; height:30px; padding:0 12px; }
.svp-snap { color:var(--sv-muted); }
.svp-banner { flex:none; padding:8px 14px; background:var(--sv-warn-bg); color:var(--sv-warn); font-size:12px; border-bottom:1px solid var(--sv-border); }
.svp-note-quiet { background:var(--sv-surface); color:var(--sv-muted); border:1px solid var(--sv-border); }
a.svp-link { font-size:inherit; }
a.svp-btn { display:inline-flex; align-items:center; text-decoration:none; color:inherit; }
a.svp-btn.primary { color:#1a1408; }
.svp-note-link { display:flex; flex-direction:column; gap:6px; }
.svp-note-link input { width:100%; height:28px; padding:0 8px; border-radius:5px; border:1px solid var(--sv-border-strong); background:var(--sv-surface);
  color:var(--sv-text); font:11.5px ui-monospace, monospace; }
.svp-venue { font-size:14px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.svp-meta { margin-top:2px; display:flex; flex-wrap:wrap; align-items:center; gap:4px 10px; color:var(--sv-muted); font-size:12px; }
.svp-live { display:inline-flex; align-items:center; gap:5px; color:var(--sv-muted); }
.svp-live::before { content:""; width:6px; height:6px; border-radius:50%; background:var(--sv-good); }
.svp-fmt { padding:0 5px; border:1px solid var(--sv-border-strong); border-radius:3px; font-size:10.5px; font-weight:600;
  letter-spacing:.03em; color:var(--sv-muted); line-height:16px; }

/* 3D stage */
.svp-stage { flex:none; position:relative; height:clamp(260px, 52vh, 560px); background:#0b0d12; border-bottom:1px solid var(--sv-border); }

/* Scrolling body */
.svp-body { flex:1; min-height:0; overflow:auto; scrollbar-width:thin; scrollbar-color:var(--sv-border-strong) transparent; }
.svp-section { padding:14px; border-bottom:1px solid var(--sv-border); }
.svp-field + .svp-field { margin-top:14px; }
.svp-row { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.svp-label { font-size:12px; font-weight:500; color:var(--sv-muted); margin-bottom:6px; }
.svp-row .svp-label { margin:0; }
.svp-hint { margin-top:2px; font-size:11.5px; color:var(--sv-faint); }
.svp-hint .svp-link { font-size:11.5px; }
.svp-nerd .svp-results { padding:0 0 6px; margin:0 -6px 8px; border-bottom:1px solid var(--sv-border); }

/* Segmented control */
.svp-seg { display:flex; padding:2px; gap:2px; background:var(--sv-surface); border:1px solid var(--sv-border); border-radius:7px; }
.svp-seg button { flex:1 1 auto; min-width:0; height:28px; padding:0 4px; border:0; border-radius:5px; background:transparent;
  color:var(--sv-muted); font-size:12px; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.svp-seg button:hover { color:var(--sv-text); }
.svp-seg button[aria-pressed="true"] { background:var(--sv-raised); color:var(--sv-text); box-shadow:inset 0 0 0 1px var(--sv-border-strong); }
.svp-seg.small button { height:24px; font-size:11.5px; padding:0 9px; flex:none; }

/* Stepper */
.svp-stepper { display:inline-flex; align-items:center; border:1px solid var(--sv-border); border-radius:7px; background:var(--sv-surface); }
.svp-stepper button { width:28px; height:28px; border:0; background:transparent; color:var(--sv-muted); font-size:15px; line-height:1; }
.svp-stepper button:hover:not(:disabled) { color:var(--sv-text); background:var(--sv-raised); }
.svp-stepper button:disabled { opacity:.35; cursor:default; }
.svp-stepper output { min-width:26px; text-align:center; font-weight:600; font-variant-numeric:tabular-nums; }
.svp-stepper button:first-child { border-radius:6px 0 0 6px; } .svp-stepper button:last-child { border-radius:0 6px 6px 0; }

/* Class chips (also the colour key) */
.svp-chips { display:flex; flex-wrap:wrap; gap:6px; }
.svp-chip { display:inline-flex; align-items:center; gap:7px; height:28px; padding:0 10px 0 8px; border-radius:6px;
  border:1px solid var(--sv-border); background:var(--sv-surface); font-size:12px; }
.svp-chip:hover { border-color:var(--sv-border-strong); }
.svp-chip .sw { width:10px; height:10px; border-radius:2px; }
.svp-chip .pr { color:var(--sv-muted); font-variant-numeric:tabular-nums; }
.svp-chip[aria-pressed="false"] { color:var(--sv-faint); background:transparent; }
.svp-chip[aria-pressed="false"] .sw { background:transparent !important; box-shadow:inset 0 0 0 1.5px var(--sv-faint); }
.svp-chip[aria-pressed="false"] .pr { color:var(--sv-faint); }

/* Switch */
.svp-switch { display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-size:12.5px; }
.svp-switch input { appearance:none; width:30px; height:18px; margin:0; border-radius:9px; background:var(--sv-border-strong);
  position:relative; cursor:pointer; transition:background .15s; }
.svp-switch input::after { content:""; position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%;
  background:var(--sv-text); transition:transform .15s; }
.svp-switch input:checked { background:var(--sv-accent); }
.svp-switch input:checked::after { transform:translateX(12px); background:#1a1408; }

/* Notice (e.g. a seat that can't be outlined on BookMyShow) */
.svp-note { margin:10px 14px 0; padding:8px 10px; border-radius:6px; background:var(--sv-warn-bg); color:var(--sv-warn); font-size:12px; line-height:1.4; }

/* Stats for nerds */
.svp-nerd { border-top:1px solid var(--sv-border); }
.svp-nerd > summary { list-style:none; cursor:pointer; padding:12px 14px; color:var(--sv-muted); font-size:12px; font-weight:500;
  display:flex; align-items:center; gap:8px; }
.svp-nerd > summary::-webkit-details-marker { display:none; }
.svp-nerd > summary::before { content:""; width:6px; height:6px; border-right:1.5px solid currentColor; border-bottom:1.5px solid currentColor;
  transform:rotate(-45deg); transition:transform .15s; }
.svp-nerd[open] > summary::before { transform:rotate(45deg); }
.svp-nerd > summary:hover { color:var(--sv-text); }
.svp-nerd-body { padding:0 14px 16px; }
.svp-stats { display:grid; grid-template-columns:auto 1fr; gap:4px 12px; margin:0; font-size:12px; }
.svp-stats dt { color:var(--sv-faint); white-space:nowrap; }
.svp-stats dd { margin:0; color:var(--sv-muted); font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
.svp-cols { padding:0 6px 4px !important; }

/* Weights */
.svp-weights { display:grid; grid-template-columns:minmax(96px, auto) 1fr 18px; align-items:center; gap:6px 10px; }
.svp-weights label { font-size:12px; color:var(--sv-muted); }
.svp-weights output { font-size:12px; text-align:right; font-variant-numeric:tabular-nums; color:var(--sv-text); }
.svp-weights input[type=range] { width:100%; accent-color:var(--sv-accent); height:16px; margin:0; }

/* Results */
.svp-results { padding:6px 8px 10px; }
.svp-h { display:flex; align-items:baseline; justify-content:space-between; gap:8px; padding:10px 6px 6px; }
.svp-h h2 { margin:0; font-size:13px; font-weight:600; }
.svp-h .hint { font-size:11px; color:var(--sv-faint); }
.svp-list { list-style:none; margin:0; padding:0; }
.svp-item { display:grid; grid-template-columns:18px 1fr auto; align-items:center; gap:10px; width:100%; padding:7px 8px;
  border:0; border-radius:6px; background:transparent; text-align:left; position:relative; }
.svp-item:hover { background:var(--sv-raised); }
.svp-item[aria-current="true"] { background:var(--sv-raised); }
.svp-item[aria-current="true"]::before { content:""; position:absolute; left:0; top:8px; bottom:8px; width:2px; border-radius:1px; background:var(--sv-accent); }
.svp-rank { font-size:11px; color:var(--sv-faint); text-align:right; font-variant-numeric:tabular-nums; }
.svp-seat { font-weight:600; font-variant-numeric:tabular-nums; }
.svp-sub { display:flex; align-items:center; gap:6px; font-size:11.5px; color:var(--sv-muted); margin-top:1px; }
.svp-sub .sw { width:7px; height:7px; border-radius:2px; flex:none; }
.svp-sub .orphan { color:var(--sv-warn); }
.svp-odds { display:flex; flex-direction:column; align-items:flex-end; gap:4px; min-width:76px; }
.svp-odds .top { display:flex; align-items:center; gap:6px; }
.svp-odds .pct { font-size:12px; font-weight:600; font-variant-numeric:tabular-nums; }
.svp-odds .bar { width:64px; height:3px; border-radius:2px; background:var(--sv-border); overflow:hidden; }
.svp-odds .bar i { display:block; height:100%; background:var(--sv-muted); }
.svp-odds.good .bar i { background:var(--sv-good); }
.svp-tag { font-size:10.5px; font-weight:600; padding:1px 6px; border-radius:4px; }
.svp-tag.good { color:var(--sv-good); background:var(--sv-good-bg); }
.svp-tag.warn { color:var(--sv-warn); background:var(--sv-warn-bg); }
.svp-empty-list { padding:8px 6px 4px; color:var(--sv-faint); font-size:12px; }
.svp-busy { font-size:11px; color:var(--sv-faint); }

/* Footer */
.svp-foot { color:var(--sv-faint); font-size:11.5px; line-height:1.5; }
.svp-link { padding:0; border:0; background:none; color:var(--sv-muted); text-decoration:underline; text-underline-offset:2px; font-size:11.5px; }
.svp-link:hover { color:var(--sv-text); }

/* Full-panel states */
.svp-state { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:32px 28px; gap:10px; }
.svp-state svg { color:var(--sv-faint); }
.svp-state h2 { margin:4px 0 0; font-size:14px; font-weight:600; }
.svp-state p { margin:0; max-width:300px; color:var(--sv-muted); font-size:12.5px; }
.svp-actions { display:flex; gap:8px; margin-top:8px; }
.svp-btn { height:32px; padding:0 14px; border-radius:7px; border:1px solid var(--sv-border-strong); background:var(--sv-raised); font-weight:500; font-size:12.5px; }
.svp-btn:hover { background:var(--sv-hover); }
.svp-btn.primary { background:var(--sv-accent); border-color:var(--sv-accent); color:#1a1408; }
.svp-btn.primary:hover { filter:brightness(1.06); }
.svp-spinner { width:18px; height:18px; border-radius:50%; border:2px solid var(--sv-border-strong); border-top-color:var(--sv-muted);
  animation:svp-spin .8s linear infinite; }
@keyframes svp-spin { to { transform:rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .svp * { transition:none !important; animation-duration:0s !important; } }
`;
