export const styles = `
:root {
  color-scheme:light;
  --bg:var(--orca-background,#f5f7fa);
  --fg:var(--orca-foreground,#172437);
  --surface:var(--orca-card,#fff);
  --text:var(--orca-card-foreground,var(--fg));
  --muted:color-mix(in srgb,var(--fg) 26%,var(--orca-muted-foreground,#657388));
  --line:var(--orca-border,#d8dfe7);
  --blue:#1762b4; --purple:#7752aa; --amber:#a05509; --green:#04725f; --red:#bd3346;
  --color:var(--blue);
}
:root.dark {
  color-scheme:dark;
  --bg:var(--orca-background,#1d2229);
  --fg:var(--orca-foreground,#e0e7f0);
  --surface:var(--orca-card,#252c35);
  --muted:color-mix(in srgb,var(--fg) 20%,var(--orca-muted-foreground,#98a7b7));
  --line:var(--orca-border,#394453);
  --blue:#8cc4ff; --purple:#c7aaff; --amber:#ffbf61; --green:#6cdabb; --red:#ff919d;
}
* {box-sizing:border-box;min-width:0}
body {margin:0;background:var(--bg);color:var(--fg);font:13px/1.5 var(--orca-font-sans,system-ui,sans-serif);overflow-wrap:anywhere}
main {max-width:640px;margin:auto;padding:10px 12px 20px}
h2,h3,p,ul,ol {margin:0}
h2 {font-size:14px;font-weight:650}
h3 {font-size:13px}
p {white-space:pre-wrap}
button,input,select {font:inherit;color:inherit;border:1px solid var(--line);border-radius:7px;background:transparent;padding:5px 9px}
button,select,summary {cursor:pointer}
button {display:inline-flex;align-items:center;justify-content:center;gap:5px}
button:disabled {opacity:.45;cursor:default}
button:hover:not(:disabled),.active {background:color-mix(in srgb,currentColor 7%,transparent)}
:focus-visible,label:focus-within {outline:2px solid var(--blue);outline-offset:2px}
svg {fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;display:block}
.icon {width:16px;height:16px;flex:none}
.row,h2,h3,.avatar,.node span,.execution strong,.summary small,.error {display:flex;align-items:center;gap:6px}
.row {justify-content:space-between}
small,time,.light {color:var(--muted);font-size:12px;font-weight:400}
time,small,.count,b {font-variant-numeric:tabular-nums}
header {margin-bottom:10px}
.avatar {color:var(--blue);background:color-mix(in srgb,currentColor 12%,transparent);border-radius:8px;justify-content:center;width:30px;height:30px;flex:none}
.avatar svg {width:20px;height:20px}
.tool {color:var(--muted)}
.tool {width:30px;height:30px;padding:5px;flex:none;border:none}
.tool svg {width:18px;height:18px}
.active,.tool:hover {color:var(--blue)}
.tools {display:flex;gap:6px}
input,select,option {background:var(--surface);color:var(--text);width:100%}
.tools select {width:76px;flex:none;padding:4px;font-size:12px}
#overview {border:1px solid var(--line);border-bottom:0;border-radius:13px 13px 0 0;margin:0;
  background:linear-gradient(115deg,color-mix(in srgb,var(--green) 9%,var(--surface)),var(--surface) 56%,color-mix(in srgb,var(--blue) 7%,var(--surface)));padding:3px 8px 0}
.gauges {display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:center}
.gauge {display:grid;gap:1px}
.gauge+.gauge {border-left:1px solid var(--line);padding-left:9px}
#overview button {border:none;padding:0}
#overview button[aria-pressed=true] {box-shadow:inset 0 -2px currentColor;color:var(--blue)}
.gauge-title {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0 3px}
#overview .picker {gap:2px;font-size:13px;font-weight:650;height:25px;white-space:nowrap}
.picker .icon {width:14px;height:14px;color:var(--muted)}
#overview .picker:is(.chosen,[aria-expanded=true]) {color:var(--blue)}
.picker[aria-expanded=true] svg {transform:rotate(180deg);color:inherit}
.stat {color:var(--muted);font-size:11px;gap:3px;font-variant-numeric:tabular-nums;line-height:24px;white-space:nowrap}
.stat strong {color:var(--text);font-size:14px;font-weight:650}
.stat span {margin-left:-2px}
.gauge:has(.on) .stat strong {color:var(--green)}
.gauge+.gauge:has(.on) .stat strong {color:var(--blue)}
.rings {height:28px;display:flex;gap:3px;align-items:center;overflow-x:auto;scrollbar-width:none;padding:2px 1px}
#overview .ring {border-radius:50%;flex:none;width:24px;height:24px;border:1px solid var(--line);position:relative}
.ring .portrait {width:18px;height:18px;font-size:11px;pointer-events:none}
.ring .portrait svg {width:13px;height:13px}
#overview .ring.on {border:2px solid var(--green)}
.ring.on:after,.ring.attention:after {content:'';position:absolute;right:-1px;bottom:-1px;background:var(--green);width:6px;height:6px;border-radius:50%;border:1px solid var(--surface)}
#overview .ring.attention {border:2px solid var(--amber)}
.ring.attention:after {background:var(--amber);border-radius:2px}
#overview .ring.unsure {border:1px dashed var(--muted)}
#overview .ring[aria-pressed=true],#overview .ring:focus-visible {outline:2px solid var(--blue);outline-offset:-1px;box-shadow:none}
@media(prefers-reduced-motion:no-preference) {
  .ring,.stat,.node {transition:background .2s,transform .2s,box-shadow .2s}
  .ring:hover {transform:translateY(-1px)}
  .on:before,.ring.on:after {animation:arrive .45s ease-out}
  @keyframes arrive {from {opacity:.35;transform:scale(.85)}}
}
.tools {padding:6px 7px 7px;align-items:center;gap:5px;background:var(--surface);border:1px solid var(--line);border-top:0;border-radius:0 0 13px 13px;margin:0 0 9px}
.tools input,.tools select {height:27px;font-size:12px;padding:3px 6px}
.tools input {background:var(--bg);flex:1;min-width:0;color:var(--text)}
.tools input::placeholder {color:var(--muted)}
#toolbar [hidden] {display:none}
#pick-scope {flex:none;height:28px;font-size:12px;gap:5px;padding:0 5px 0 7px;font-weight:550;border-color:transparent;background:color-mix(in srgb,var(--muted) 11%,transparent)}
#pick-scope b {font-size:12px;font-weight:600;color:var(--muted);font-variant-numeric:tabular-nums}
#pick-scope:is(.chosen,[aria-expanded=true],:hover) {color:var(--blue);background:color-mix(in srgb,var(--blue) 13%,transparent)}
#pick-scope.chosen b {color:inherit}
#toolbar #reset {height:25px;width:19px;margin-left:-4px;flex:none;color:var(--muted)}
#toolbar #reset:hover {color:var(--blue)}
/* A single context row separates global activity from local results. */
#overview .profile {display:flex;align-items:center;gap:7px;min-height:29px;margin:1px -8px 0;
  padding:3px 8px 0;background:var(--surface);border-top:1px solid var(--line)}
#overview #home {gap:2px;height:24px}
#home .icon {width:14px}
.profile strong {flex:1;font-size:13px;line-height:1.4;font-weight:650;color:var(--text);
  display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.profile-info {display:flex;align-items:center;gap:7px;flex:none}
.profile-info small {font-size:12px;white-space:nowrap}
#overview .why {display:block;font-size:11px;color:var(--amber)}
#overview .ring[aria-pressed=true] {outline-offset:0;outline-width:1px;box-shadow:0 0 0 1px var(--surface) inset}
#overview .ring[aria-pressed=true]:before {content:'✓';position:absolute;z-index:1;top:-3px;left:-2px;
  width:11px;height:11px;font:bold 10px/11px system-ui;border-radius:50%;background:var(--blue);color:var(--surface)}
#overview .ring[aria-pressed=true]:focus-visible {outline-width:2px}

#refresh-info {max-height:90vh;width:min(330px,94vw);padding:13px;border:1px solid var(--line);background:var(--surface);color:var(--text);border-radius:13px}
#refresh-info::backdrop {background:#1017225c}
#refresh-info button {padding:3px 8px;font-size:12px}
#refresh-info .observations>div {display:flex;justify-content:space-between;gap:4px;font-size:11px;line-height:2.1;font-variant-numeric:tabular-nums}
#refresh-info .observations>div:first-child {color:var(--blue);font-size:12px;margin:6px 0}
#refresh-info .observations>div:nth-child(6) {border-top:1px solid var(--line);padding-top:6px;margin-top:6px;color:var(--muted)}
.tools #refresh {width:25px;height:26px;padding:2px}
#picker-menu {position:fixed;z-index:10;overflow-y:auto;overscroll-behavior:contain;overflow-anchor:none;
  padding:4px;border-radius:12px;background:var(--surface);border:1px solid var(--line);color:var(--text);
  box-shadow:0 8px 30px #101a2c29,0 2px 5px #101a2c14;scrollbar-width:thin}
#picker-menu button {width:100%;border:0;display:grid;grid-template-columns:26px minmax(0,1fr) auto 14px;text-align:left;
  gap:8px;padding:7px;min-height:42px;line-height:1.4;overflow-wrap:anywhere;justify-items:start}
#picker-menu button:first-child {position:sticky;top:0;z-index:1;background:var(--surface);min-height:36px;box-shadow:0 -5px var(--surface),0 2px var(--surface)}
#picker-menu button:first-child:after {content:'';position:absolute;bottom:-2px;left:5px;right:5px;border-bottom:1px solid var(--line)}
#picker-menu button:nth-child(2) {margin-top:5px}
#picker-menu button[aria-checked=true] {background:color-mix(in srgb,var(--blue) 12%,var(--surface));color:var(--blue)}
#picker-menu button:hover:not([aria-disabled=true]) {background:color-mix(in srgb,var(--muted) 16%,var(--surface))}
#picker-menu button:focus-visible {outline-offset:-2px}
#picker-menu button[aria-disabled=true] {opacity:.55;cursor:default}
#picker-menu .portrait {width:25px;height:25px}
#picker-menu .portrait svg {width:16px;height:16px}
.directory-icon {display:grid;place-items:center;height:25px;width:25px;background:color-mix(in srgb,var(--blue) 10%,transparent);border-radius:7px;color:var(--blue)}
.menu-label {color:var(--muted);font-size:11px;font-weight:550;padding:4px 8px}
.menu-label:not(:first-child) {border-top:1px solid var(--line);margin-top:4px;padding-top:7px}
#picker-menu[data-kind=scope] button {min-height:32px;padding:5px 9px;margin:0;grid-template-columns:17px minmax(0,1fr) auto 14px;gap:9px}
#picker-menu[data-kind=scope] small {font-variant-numeric:tabular-nums;font-size:12px}
#picker-menu[data-kind=scope] button[aria-checked=true] {font-weight:600}
#picker-menu[data-kind=scope] button[aria-checked=true] small {color:inherit}
#picker-menu .mark {color:var(--color)}
#picker-menu .mark .icon {width:15px;height:15px}
.choice-text {display:grid;gap:2px}
#picker-menu strong {font-weight:600}
#picker-menu small {font-size:11px}
.choice-state {white-space:nowrap;justify-self:end}
.tick {color:var(--blue);font-weight:750;font-size:14px;visibility:hidden}
[aria-checked=true]>.tick {visibility:visible}
@media (prefers-reduced-motion:no-preference) {
  #picker-menu:not([hidden]) {animation:reveal .12s ease-out}
  @keyframes reveal {from {opacity:.45;transform:translateY(-2px)}}
}
#home {white-space:nowrap;flex:none;color:var(--blue);font-size:12px;padding:3px;border:none}
.dispatch-links {display:flex;gap:2px 6px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.dispatch-links .link {font-size:11px;padding:2px 0}
.dispatch-links .link.branch {padding-left:5px}
#overview .ring.delegated {border-style:dashed}
.ring.delegated:after {border-radius:1px;transform:rotate(45deg)}
.dispatch-links .icon {width:12px}
.progress {margin:0 11px 7px;font-size:12px;color:var(--text)}
.progress small {display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px}
.progress p {line-height:1.65;user-select:text}
#chat svg,.workspace svg {width:12px;height:12px}
.criteria summary span {font-size:12px;font-weight:400}
.criteria[open] summary span {display:none}
.criteria summary,.detail summary {font-size:12px;color:var(--text)}
.detail p {user-select:text}
#fold {justify-self:center;color:var(--muted)}
#fold svg {transform:rotate(180deg)}
.execution>div {padding:6px 0;border-top:1px solid var(--line)}
.execution strong {font-size:12px}
.planned,.canceled,.stopped,.other {--color:var(--muted)}
.in_progress,.working,.starting {--color:var(--blue)}
.done,.completed {--color:var(--green)}
.waiting {--color:var(--purple)}
.needs_you,.blocked {--color:var(--amber)}
.failed,.lost {--color:var(--red)}
.lead {margin:14px 2px 8px;min-height:25px}
.lead h2 {margin-right:auto}
.count,.badge {font-size:12px;font-weight:550;padding:1px 7px;border-radius:6px;color:var(--color);background:color-mix(in srgb,currentColor 11%,transparent)}
.count {color:var(--muted);border-radius:10px}
#reset {padding:2px;border:0;color:var(--blue);font-size:12px}
#reset svg {width:13px}
article {background:var(--surface);color:var(--text);border:1px solid var(--line);border-radius:11px;padding:0;margin-bottom:9px;scroll-margin:8px}
article:hover,article:has([aria-expanded=true]) {border-color:color-mix(in srgb,var(--color) 50%,var(--line))}
.summary {display:grid;gap:5px;text-align:left;width:100%;padding:11px 12px;border:0;justify-content:stretch;border-radius:11px}
.summary:hover:not(:disabled) {background:color-mix(in srgb,var(--color) 4%,transparent)}
.summary .row {gap:7px}
.read-links {display:flex;gap:3px 10px;padding:0 10px 7px;flex-wrap:wrap}
.read-links button,#search-all {border:0;color:var(--blue);font-size:12px;padding:3px 0}
body:has(.reader[open]) {overflow:hidden}
.reader[open] {display:flex;flex-direction:column;position:fixed;inset:0;margin:0;width:100%;height:100%;max-height:none;max-width:none;padding:0;border:0;background:var(--bg);color:var(--fg);overflow:hidden}
.reader-head {display:grid;gap:4px;padding:7px 10px;border-bottom:1px solid var(--line);background:var(--surface)}
.reader-head button,.reader .file,.reader .earlier,.materials>button {flex:none;border:0;color:var(--blue);padding:4px;font-size:12px}
.reader-head:has(select[hidden]) .reader-bar {position:absolute;right:10px;top:8px}
.reader-head:has(select[hidden]) .row:first-child {padding-right:75px}
.reader-head:has(select[hidden]) .row:first-child:has(+.reader-bar button:first-child:not([hidden])) {padding-right:130px}
.reader-head strong {margin-right:auto;font-size:13px}
.reader-head select {width:auto;max-width:65%;flex:1;padding:3px;font-size:12px}
.reader-actions {display:flex;gap:4px}
.reader button[hidden],.scope-note:empty {display:none}
.reader-actions .fresh {color:var(--green);font-weight:650}
.scope-note {font-size:11px;padding-left:4px}
.reader-body {flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:10px;outline:none;overflow-anchor:none}
.reading-pane,.messages,.materials {display:grid;gap:10px;max-width:650px;width:100%;margin:auto}
.materials {padding-bottom:10px}
.reader-body>button {margin:6px 5px 6px 0}
.reader-body :is(p,h2,h3,summary,b,pre,code,blockquote) {overflow-wrap:anywhere;user-select:text}
.reader-body p,.markdown {font-size:14px;line-height:1.68;white-space:pre-wrap}
.markdown .spacer {height:8px}
.markdown pre,.markdown code {background:color-mix(in srgb,var(--muted) 12%,transparent);white-space:pre-wrap;font-size:12px;padding:2px 4px;border-radius:4px}
.markdown code {display:inline}
.markdown blockquote {margin:3px 0;padding-left:9px;border-left:2px solid var(--line);color:var(--muted)}
.markdown h3 {margin:7px 0 3px;font-size:15px}
.bubble {padding:8px 4px}
.bubble.user,.bubble.event {background:color-mix(in srgb,var(--blue) 8%,var(--surface));padding:10px;border-radius:10px}
.bubble .row {gap:6px;margin-bottom:6px;justify-content:flex-start}
.bubble .row>*:not(b) {flex:none}
.bubble .portrait {width:21px;height:21px;background:var(--green);font-size:11px;color:var(--bg)}
.bubble .portrait svg {width:14px;height:14px;color:white}
.user .portrait {background:var(--blue)}
.bubble b {font-size:12px}
.bubble time {margin-left:auto;font-size:11px}
.bubble.event time {display:block}
.bubble .marker {display:block;margin-bottom:6px;font-size:11px;color:var(--blue)}
.reader summary {padding:7px 0}
.reader .file {border:1px solid var(--line);padding:5px 8px;margin-top:4px;max-width:100%;overflow-wrap:anywhere}
.summary .row > svg {color:var(--muted)}
.summary time {margin-left:auto}
.summary .badge+small {margin-right:auto}
.summary strong {font-size:14px;font-weight:600;line-height:1.48}
.summary[aria-expanded=true] .row svg {transform:rotate(180deg)}
.summary[aria-expanded=false] strong,.preview {display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.preview {color:color-mix(in srgb,var(--text) 40%,var(--muted));line-height:1.55}
.summary small .icon {width:14px}
.detail {display:grid;gap:7px;border-top:1px solid var(--line);padding:8px 11px 5px}
.question,.message,.error,.empty {background:color-mix(in srgb,var(--color) 8%,transparent);padding:10px;border-radius:8px}
.question {display:grid;gap:6px}
ol {padding-left:20px}
.go {background:var(--blue);color:var(--bg);font-weight:600;border:none;padding:8px}
.go:hover:not(:disabled) {background:var(--blue);filter:brightness(.92)}
summary {color:var(--muted);font-weight:500;cursor:pointer}
details>*+* {margin-top:6px}
code {font-size:12px;display:block;user-select:all}
.execution .badge {flex:none}
.execution p {margin-top:4px}
.execution details {margin-top:6px}
.empty {display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:7px;color:var(--muted);padding:12px 5px;margin-bottom:12px;font-size:12px}
.empty button {font-size:12px;padding:3px 5px;color:var(--blue);border:0}
.empty svg {width:19px;height:19px}
#items .empty {background:none;display:grid;grid-template-columns:auto auto;justify-items:center;gap:4px 7px;padding:16px 0;color:var(--muted)}
.empty button {grid-column:1/-1}
#items .group {border:0;padding:0;background:none}
.group .spaces {background:var(--surface);padding:9px 10px}
.owner article {border:0;border-radius:9px;margin-bottom:6px}
.owner article:has(.detail) {box-shadow:inset 2px 0 var(--color)}
.owner .summary {gap:4px;padding:9px 10px 7px}
.owner .summary .badge {font-size:11px}
.owner .summary strong {font-size:13px}
.owner .summary .preview {font-size:12px}
.owner .read-links button {font-size:11px}
.owner .read-links {gap:3px 11px;padding-bottom:6px}
.error {color:var(--red);--color:var(--red)}
.error button {flex:none}
.message,.error {margin:6px 0}
main[aria-busy=true] .message {color:var(--blue)}
.flow .message {margin:0;padding:0;background:none;font-size:12px}
main[aria-busy=true] button:disabled {opacity:.78}

#refresh.reading svg {animation:spin 1.4s linear infinite}
@keyframes spin {to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce) {#refresh svg {animation:none!important}}
.group {border:1px solid var(--line);border-radius:11px;background:var(--surface);color:var(--text);margin-bottom:10px;padding:0 10px}
.sectionTitle,.columns {min-height:36px}
.group h2 .icon {color:var(--blue)}
.group>p,.warnings {padding:6px 0 9px;color:var(--muted);font-size:12px}
.cut,.origin {white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}
.identity {display:grid;gap:1px;padding:3px 0}
.identity .why {margin:-3px 0 5px 33px}
.chats {white-space:nowrap;font-size:11px;flex:none}
.independent h3 {padding:6px 0;color:var(--muted);font-weight:500}
.independent,.owner .project {margin-bottom:10px}
.portrait {display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:50%;overflow:hidden;color:white;font-size:16px;font-weight:600;box-shadow:0 0 0 1px var(--line)}
.portrait svg {width:21px;height:21px;stroke-width:1.9}
.portrait canvas {display:block;width:100%;height:100%;background:var(--surface)}
.portrait:has(canvas) {position:relative}
.portrait canvas {position:absolute;inset:0}
.state {display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;flex:none}
.state:before {content:'';width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.55}
.live {color:var(--green)}
.hold,.warnings summary {color:var(--amber)}
.live:before,.hold:before {opacity:1}
.link {border:none;color:var(--blue);font-size:12px;padding:4px 0}
.project summary svg {width:14px;color:var(--muted)}
.project[open] summary svg {transform:rotate(180deg)}
.project summary {list-style:none;padding:7px 0;color:var(--text)}
.project summary:hover {color:var(--blue)}
.project strong {margin-right:auto}
.taskline {font-size:12px;color:var(--muted);margin-top:2px}
.spaces {padding:8px 9px;margin:0 0 8px;background:var(--bg);border-radius:7px}
.space {border-top:1px solid var(--line);margin-top:7px;padding-top:6px}
.space b {font-weight:500}
.task {margin:5px 0;border-left:2px solid var(--line);padding-left:8px}
.link {display:flex;text-align:left;justify-content:start;max-width:100%}
.warnings {border-radius:8px;padding:8px 10px;margin-bottom:8px;background:color-mix(in srgb,var(--amber) 8%,transparent)}
.summary .origin {display:block}
.summary .badge,.summary time {flex:none}
.summary small.origin {margin-right:auto}
article,#items,.tools,.flow,.activity {scroll-margin-top:8px}
.lead {margin:4px 0 8px}
#items {margin-bottom:10px}
.owner {position:relative;margin-bottom:10px}
.owner-title {display:flex;gap:7px;padding:3px 0 6px;text-align:left;width:100%;border:none}
.owner-title strong {margin-right:auto;font-size:14px}
.owner-title .icon {transform:rotate(-90deg);color:var(--muted)}
.owner-title .state {font-size:11px}
.owner-title .portrait {width:26px;height:26px}
.owner:has(.owner-title) article {margin-left:12px;position:relative}
.owner:has(.owner-title) article:before {content:'';position:absolute;left:-12px;top:0;width:8px;height:20px;border:solid var(--line);border-width:0 0 1px 1px;border-radius:0 0 0 6px}
.owner-title+article:before {top:-7px!important;height:27px!important}
.work-tree {display:grid;gap:4px;padding:0 11px 6px}
.work-tree:not(:has(*)) {display:none}
.work-tree>.state {justify-self:start;font-size:11px}
.work-tree .branch {display:flex;align-items:start;gap:5px;border-left:2px solid var(--line);padding-left:6px}
.work-tree .icon {width:14px;height:16px}
.work-tree .preview {font-size:12px}
.work-tree .preview time {white-space:nowrap}
.summary[aria-expanded=true] .preview {display:block}
.summary strong {line-height:1.46}
.read-links {gap:3px 8px}
.profile .state {font-size:11px}
.summary[aria-expanded=false] strong {-webkit-line-clamp:2}
.branch span {overflow-wrap:anywhere}
.link.workspace {justify-content:space-between;width:100%;color:var(--text);font-size:13px;padding:3px 0}
.workspace span {white-space:nowrap;display:flex;align-items:center;gap:3px;font-size:11px;color:var(--blue);flex:none}
.session {font-size:13px;padding:2px 0;overflow-wrap:anywhere}
.session span {font-size:16px;line-height:1}
.project[open]+.quick {display:none}
.quick {margin:-6px 0 5px}
.space:first-child {border-top:0;padding-top:0;margin-top:0}
.space>.link+small {font-size:11px}
.space .task {margin-top:7px}
@media(max-width:320px) {
  #pick-scope {gap:3px;padding:0 4px}
  #toolbar {gap:4px;padding:5px 6px 6px}
  #toolbar input {font-size:11px;padding:3px 5px}
  #overview .profile {margin-inline:-6px;padding-inline:6px;gap:5px}
  .profile-info {gap:5px}
  .profile-info small {font-size:11px}
  .profile strong {font-size:12px}
  .gauges {gap:5px}
  #overview .picker {font-size:12px;gap:0}
  .picker .icon {width:12px}
  .stat {font-size:10px;gap:2px}
  .stat strong {font-size:13px}
  #picker-menu button {gap:6px;padding:7px 5px}
  #overview {padding:3px 6px 0}
  .gauge+.gauge {padding-left:6px}
  .rings {gap:2px}
  #overview .ring {width:22px;height:22px}
  .ring .portrait {width:16px;height:16px}
      main {padding:8px}
  .tools input {font-size:12px;padding:5px 6px}
  .owner-title {gap:5px}
  .owner-title strong {font-size:13px}
  .group {padding:0 7px}
  .summary {padding:10px}
  .summary .row {gap:4px}
}

.owner .summary {padding:10px 11px 6px;gap:5px}
.owner .summary strong {font-size:14px;line-height:1.4}
.summary .badge {display:flex;align-items:center;gap:4px;padding:2px 6px 2px 4px}
.summary .badge svg,.read-links svg {width:13px;height:13px}
.summary .preview {line-height:1.58;text-align:left}
.summary .preview.qualified {-webkit-line-clamp:3}
.summary .preview b {font-size:11px;color:var(--color);margin-right:7px}
.owner .read-links {gap:5px;align-items:center;padding:0 11px 9px}
.owner .read-links button {font-size:12px;min-height:24px}
.owner .read-links .read {margin-left:auto;white-space:nowrap;color:var(--muted)}
.owner .read-links .asset,.owner .read-links .more {background:color-mix(in srgb,currentColor 9%,transparent);padding:3px 7px;gap:4px;font-weight:550;max-width:100%}
.owner .read-links .more {color:var(--muted);font-weight:450}
.owner .read-links button:hover {background:color-mix(in srgb,currentColor 15%,transparent);color:var(--blue)}
.files {flex:1 0 100%;font-size:12px}
.files>div,.context-links {display:flex;flex-wrap:wrap;gap:5px 9px}
.files summary,.detail summary {padding:3px 0}
.context-links {justify-content:space-between}
.line-jump {display:flex;width:calc(100% - 20px);margin:0 10px 6px;padding:3px 0;border:0;font-size:11px;color:var(--blue);justify-content:start}
.line-jump span {text-align:left;flex:1;color:var(--muted)}
.line-jump .icon {width:14px}
.milestones {font-size:12px;user-select:text;scroll-margin-top:10px}
.milestones h3 {font-size:13px;display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 9px;margin:2px 0 7px}
.milestones h3 small,.line-limit {font-size:11px;line-height:1.5}
.milestones ol {list-style:none;padding:0;margin:5px 0}
.line-date {font-size:11px;font-weight:600;color:var(--muted);margin:5px 0}
.line-event {display:grid;grid-template-columns:41px minmax(0,1fr);--lane:var(--blue);--indent:0px}
.line-event time {font-size:11px;line-height:18px;margin-top:4px}
.line-track {position:relative;padding:0 0 6px calc(11px + var(--indent));border-left:1px solid var(--line)}
.line-track::before {content:"";position:absolute;left:-4px;top:9px;width:7px;height:7px;border-radius:50%;background:var(--lane);box-shadow:0 0 0 2px var(--surface)}
.line-event:last-child .line-track {border-color:transparent;padding-bottom:0}
.line-event:last-child .line-track::before {background:var(--green)}
.line-event.level-1 {--indent:9px}
.line-event.level-2 {--indent:20px}
.line-event.level-3 {--indent:30px}
.line-event:not(.level-0).lane-1 {--lane:var(--purple)}
.line-event:not(.level-0).lane-2 {--lane:var(--green)}
.line-event:not(.level-0) .line-track::before {height:10px;width:calc(var(--indent) + 5px);top:2px;left:-1px;box-shadow:none;background:none;border:solid var(--lane);border-width:0 0 1px 1px;border-radius:0 0 0 6px}
.line-body {width:100%;text-align:left;display:block;border:none;padding:4px 2px;line-height:18px;font-size:12px;border-radius:5px;overflow-wrap:anywhere}
.line-event:not(.level-0) .line-body {padding:4px 6px;background:color-mix(in srgb,var(--lane) 6%,transparent);border-left:2px solid color-mix(in srgb,var(--lane) 62%,var(--line))}
button.line-body:hover {background:color-mix(in srgb,var(--lane) 13%,transparent)!important}
.line-head {display:flex;align-items:center;flex-wrap:wrap;gap:0 5px;font-weight:550}
.line-head b {color:var(--lane);font-size:11px}
.line-head .icon {width:11px;height:11px;color:var(--muted);margin-left:auto}
.line-text {color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}

.detail .execution .row {gap:4px}
@media(max-width:310px) {
  .owner .summary strong {font-size:13px}
  .owner .read-links button {font-size:11px}
}

/* Both object pickers remain peers. Give names and portraits a full row each. */
.gauges{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:2px 12px}
.gauges .gauge{display:contents}
.gauge+.gauge .gauge-title{grid-area:1/2;border-left:1px solid var(--line);padding-left:9px}
.rings{grid-column:1/-1;height:auto;padding:3px 2px;overflow:auto;gap:5px}
.rings{flex-wrap:wrap;max-height:66px}
#overview .decide{margin-left:auto;white-space:nowrap;min-height:23px;padding:1px 6px;background:color-mix(in srgb,currentColor 7%,transparent);color:var(--muted);font-size:11px}
#overview .decide.hold{color:var(--amber);font-weight:650}
/* Size each target to its full label. State changes never change that footprint. */
.strips {
  grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;align-content:start;
  gap:2px 4px;margin-inline:-4px;padding-block:1px 3px;
  max-height:86px;overflow-x:hidden;overflow-y:auto;scrollbar-width:thin;
  scroll-snap-type:y mandatory;scroll-padding-block:1px 3px
}
#overview .strip {
  display:flex;flex:none;max-width:100%;align-items:center;justify-content:flex-start;
  min-height:26px;gap:4px;padding:3px 5px;scroll-snap-align:start;
  font-size:12px;line-height:18px;font-weight:500;border-radius:6px;
  color:color-mix(in srgb,var(--fg) 45%,var(--muted))
}
.strip .cut {white-space:nowrap;overflow-wrap:normal}
.strip::before {
  content:'';box-sizing:border-box;flex:none;width:6px;height:6px;
  border-radius:50%;background:color-mix(in srgb,var(--muted) 66%,transparent)
}
.strip.on::before {background:var(--green);box-shadow:0 0 0 2px color-mix(in srgb,var(--green) 16%,transparent)}
.strip.attention::before {background:var(--amber)}
.strip.unsure::before {background:transparent;border:1px dashed var(--muted)}
#overview .strip.on {color:var(--green)}
#overview .strip:hover {background:color-mix(in srgb,var(--fg) 8%,transparent)}
#overview .strip[aria-pressed=true] {
  color:var(--blue);background:color-mix(in srgb,var(--blue) 12%,transparent);
  box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--blue) 40%,transparent)
}
#overview .strip[aria-pressed=true]:hover {background:color-mix(in srgb,var(--blue) 19%,transparent)}
#overview .strip:focus-visible {outline-offset:-2px}
@media (min-width:321px) and (max-width:348px) {
  .strips {column-gap:3px}
  #overview .strip {padding-inline:4px;font-size:11.5px}
  .strip::before {width:5px;height:5px}
}
#overview .ring[aria-pressed=true]:before{top:-2px;left:-1px}
.block-title,.from,.chatline,.query>div,.types{display:flex;align-items:center;gap:5px}
.block-title,.query>div{justify-content:space-between;min-height:28px}
.block-title h3{font-size:13px;letter-spacing:.015em}
.block-title{margin:5px 1px 3px}
.shelf article{padding:5px 9px 7px;margin-bottom:5px;border:0;border-radius:9px}
.shelf .asset,.types button{padding:3px 6px;font-size:12px;color:var(--blue);max-width:100%;border:none;background:color-mix(in srgb,currentColor 8%,transparent)}
.shelf .asset{margin:3px 5px 0 0;text-align:left}
.shelf .from{font-size:12px;color:var(--muted);border:none;padding:2px 0;justify-content:space-between;width:100%;text-align:left}
.shelf .icon{width:13px;height:13px}
.shelf details{font-size:12px;margin-top:4px}
.types{gap:3px;flex-wrap:wrap;margin-bottom:5px}
.types button{font-size:11px;color:var(--muted)}
.types button[aria-pressed=true]{color:var(--blue);font-weight:650}
.elapsed,.summary .origin{font-size:11px;white-space:nowrap;flex:none}
.elapsed{color:var(--green)}
.chatline{flex-wrap:wrap;padding:0 0 4px 32px}
.chatline span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:12px;color:var(--muted);width:100%}
.chatline .link{margin-left:auto;padding:1px 0}
#items>.chatline,.owner>.chatline:first-child{padding-left:0}
.day{font-size:11px;color:var(--muted);display:flex;gap:8px;align-items:center;margin:4px 1px}
.day:after{content:'';height:1px;background:var(--line);flex:1}
.owner .summary .row{gap:5px}
.summary .cut{font-size:11px}
.summary .row .origin{margin-right:0}
.summary .row .cut{margin-right:auto}
.loading i,.loading p{display:block;background:var(--surface);border-radius:10px;min-height:66px;margin:9px 0;padding:10px;font-size:12px;color:var(--muted)}
.loading i:before,.loading i:after{content:'';display:block;width:52%;height:10px;margin:5px;background:var(--line);border-radius:4px}
.loading i:after{width:89%;margin-top:12px}
.trace {margin:8px 0}
.trace .trail,.hit{display:grid;width:100%;text-align:left;justify-content:stretch;padding:7px 9px;border:none;background:var(--surface);margin-top:4px;font-size:12px;gap:3px}
.trace .trail{border-left:2px solid var(--line)}
.query{margin:4px 0 10px}
.query .hit small,.found{color:var(--blue);font-size:11px}
.found{display:block;margin:0 10px 5px}
.warnings:not([open]){background:none;padding:1px 0 4px}
.warnings:not([open]) summary{color:var(--muted);font-size:11px}
.warnings.urgent summary{color:var(--amber)}
@media(max-width:320px){
  .gauges{gap:1px 6px}
  .rings{gap:4px}
  .gauge+.gauge .gauge-title{padding-left:5px}
  .summary .row{flex-wrap:wrap}
}

.query>div {flex-wrap:wrap}
.summary .found{display:block}
.shelf small {font-size:11px}
.shelf .compact {display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:6px 8px}
.shelf .compact .from{flex:1;white-space:nowrap;max-width:max-content;min-width:70px}
.shelf .compact .asset{margin:0;font-size:11px}
.shelf .document .from span{font-weight:550;color:var(--text)}
.shelf .document .from b{max-width:46%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11px}
.shelf .document .from .cut{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;white-space:normal}
.shelf .document .asset{font-size:11px}
.summary .row:has(.elapsed){flex-wrap:wrap}
@media(max-width:320px) {
  .summary .row .elapsed{order:1;flex-basis:100%;line-height:1.3}
}
.shelf .compact .from span{flex:1}
.trace .trail:hover,.hit:hover{box-shadow:inset 2px 0 var(--blue)}
.hit mark,.found mark{color:inherit;font-weight:700;background:color-mix(in srgb,var(--amber) 22%,transparent);border-radius:2px}

.rings{max-height:59px;scroll-snap-type:y mandatory;scroll-padding-top:3px}
.rings>*{scroll-snap-align:start}
.shelf .compact .from{min-width:min(100%,91px)}
.shelf .from .cut{flex:1}
.shelf .from b{flex:none;font-weight:500}
@media(max-width:320px){.rings{max-height:54px}}
`
