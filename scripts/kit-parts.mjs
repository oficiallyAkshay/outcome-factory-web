// The kit of parts: every part of the page as it looks today, named once. Nothing here is designed: each part is a family of
// classes the CSS already holds, plus the selector of one real element that shows it in the running page (`pic`).
// `owns` is a pattern over class names. scripts/kit.mjs lists every class the CSS defines that no part owns: that list must be empty.
// A `pair` names two versions of one part that both stay as they are.
// The work stream note (graph-chrome.js streamNoteHtml) is the Message lines part: ntf (the floating corner), nt-add (the Add note icon button),
// nt-card and nt-read (the Markdown card), sn-in, sn-err, sn-foot and sn-left (typing, its reason, its hint and the characters left). It is not in the ribbon.
const re = s => new RegExp(`^(?:${s})$`);
export const PARTS = [
  // ---- chrome ----
  { id: 'window-bar', kind: 'bar', name: 'Window bar', pic: '.tb', owns: re('tb|tb-title|in-app|sp|tb-slots|tb-cells(-[a-z]+)?|finding|tb-cells-pop|tb-cell|foot|fm|fm-i|fl|urgent|app|full|dec|center|vbar|rail-new|norail|zoom|zcap|drag|saved') },
  { id: 'tabs', kind: 'tab', name: 'Top tabs', pic: '.tabs a', owns: re('tabs|rtabs|k|kind') },
  { id: 'view-head', kind: 'bar', name: 'View header', pic: '.vhead', owns: re('vhead|lacts|vback|vtitle|vh|ghead|gtitle|gleft') },
  { id: 'machine-menu', kind: 'menu', name: 'Machine menu', pic: '.mm', owns: re('mm|mm-btn|mm-menu|mm-ver|kx|kh|kr|ks|kg|kgs|keysd|kd') },
  { id: 'pill', kind: 'badge', name: 'Status pill', pic: '.pill', owns: re('pill|warn|neutral') },
  // ---- controls ----
  { id: 'button', kind: 'button', name: 'Button', pic: '.btn:not(.acc)', owns: re('btn|pri|acc|sm|ghost|big|lg|on|tbtn|active|tbtn-on|hx-tbtn') },
  { id: 'chip', kind: 'badge', name: 'Chip', pic: '.chip', owns: re('chip|chip-pr|chip-ck|ckn|st-chips|lchips|ug-hchip|tag|atchip|p2-chip|wn-tag|tour-chip') },
  { id: 'link', kind: 'link', name: 'Text link', pic: '.lnk', owns: re('lnk|lnk2|lk|ltri|lsrc|src') },
  { id: 'input', kind: 'input', name: 'Text field', pic: '.inp', owns: re('inp|first|field|pfield|pft|qft|pft|pbox|qbox|micnote|pe-in|pe-fld|pe-sel|pe-seg|pe-sl|pe-l|pe-n|pe-sr|pe-t|pe-row|pe-hint|pe-sub|pe-src|pe-ro|pe-fault|pe-foot|pe-form|pe-grow|pe-why|pe-own|editing|lc-ed|lc-eds|lc-edit|lc-chk|lc-who|manual|lim|skip|un|mono') },
  { id: 'radio', kind: 'input', name: 'Radio and tick box', pic: '.radio', owns: re('radio|pmulti|pick|many|pc|plist|opw|opts|op|ot|ol|okey|okn|onds|tpick|tn|st-radio|ro|reorder|ordering|whit') },
  { id: 'dialog', kind: 'dialog', name: 'Dialog and scrim', pic: '.dialog', owns: re('dialog|scrim|tmodal|tv-h|tv-a|tv-redo|cap|wide|busy|long|nowrap|solo|open') },
  { id: 'proof-drawer', kind: 'dialog', name: 'Edit proof drawer', pic: '.ep-drawer', owns: re('ep-[a-z0-9]+') },
  { id: 'toast', kind: 'text', name: 'Message lines', pic: '.msg-ok', owns: re('msg|msg-ok|msg-err|nw-msg|nw-err|st-note|st-pnote|sp-ask|calm|fy|fyi|hint|ghint|gnote|sn-err|sn-in|sn-foot|sn-left|sn-over|ntf|nt-card|nt-read|nt-add|gmsg|gmtrs|ghtip|ghostw|glinkerr|wtip|wt|ptip|tipbox|oc-tip|oc-tk-tip|oc-tips|ug-tip|hx-tip|xws-tip|hx-err|us-never|us-empty') },
  // ---- text and marks ----
  { id: 'text-marks', kind: 'text', name: 'Text marks', pic: '.m', owns: re('id|m|f|need|bad|ok|dim|dn|faint|lab|sub|h|b|t|n|d|e|w|x|s|mono|mc-note|nt|mk|rnd|why|quote|exp|val|met|tick|due|past|nil|level|lev|left|more|line|end|up|bent|moved|was|hold|held|free|ink|cool|hot|hatch|has|with|to|of|all|one|two|three|out|in|dw-dt|dw-f|dw-b|dw-t|dw-s|dw-x|dw|dwl|dw-b|done|good|idle|err|fin|r|a|c|g|p|q|o|l|u|v|y|z|k|rn|rt|rd|ro|rec|rr|rv|rq|ra|rch|rrow|rl') },
  { id: 'icon', kind: 'icon', name: 'Icon', pic: '.ico', owns: re('ico|mk|ofmark|blk|key|dmark|sign-oct|oc-sign|sign|signs|ring|signed|gsign|gsignz|hx-sign|hx-idea|sw|st-sw|wssw|gsw|gsws|wsdd|ws|wsn|wsr|wnm|wset|wscells|hstate|wslist|wslots|tlogo|tl|tmono|tmenu|trec|port|ghost|wring|wr|br|blk-lit') },
  { id: 'cell', kind: 'cell', name: 'Cell (one ticket)', pic: '.hx-cells .c', owns: re('c|cells|trace|rv|asked|h-(?:of|claude|codex|gemini|github|spillproof|poolshark)|d|r|a|p|q|g|x|n|tb-cell|ug-cell|ug-cells|lcells|st-cells|hx-cells|wscells|lc-cells|lc-c|lc-sq|lc-tks|oc-tk|oc-ring|oc-met|oc-fp|fp-lock|fp-ok|fp-bad|tks|chk|st-cstep|st-clab|slnum|slin|slstep|slwhy|st-slots|slots|slot|lpool|pc-draw|pc-note|pc-on|pc-read|pc-sel') },
  { id: 'cell-bar', kind: 'cell', name: 'Row of cells', pic: '.cells', owns: re('cells|tb-cells-g|ug-meter|runs|zero|skel|pv|pi|po|pt|pt-row|pt-t|qpv|pvout') },
  { id: 'running-light', kind: 'cell', name: 'Running light', pic: '.trace', owns: re('trace|oc-revring|rev|review|running|run|lit|focusing|focus|hot|sel|msel|gselbox|selecting|grouping|arranging|panning|linking|moving|signing|roomopen|still|enter|fly|pinned-x|ghost|working') },
  // ---- cards and rows ----
  { id: 'outcome-card', kind: 'card', name: 'Outcome card', pic: '.oc-card', owns: re('flip|fr|od|parked|pk|pn|ticket|start|starting|site|portal|oc|oc-card|oc-hd|oc-id|oc-tt|oc-pw|oc-go|tip-go|th|tb|mw|mr|one|blk|bt|cks|prb|prn|ck|pass|fail|cancelled|has-badge|oc-badges|oc-badge|you|oc-rows|oc-lines|oc-row|lb|loose|oc-all|oc-when|oc-focus|oc-keep|oc-anim|no-nums|short-cards|oc-none|oc-lt|oc-chatp|chatted|chat-fixed|chat-over|oc-wires|oc-own|oc-ghost|oc-kid|oc-pop|oc-pill|oc-wait|oc-wt|wt-lit|pills|act|ocn|gn|ci|hx-row|holds|wait|find-hit|find|wired|gwires|gworld|to-you|n3|tree|gd|kids|kl|kt|kw|kq|mg|wssw|qn|wslots|wts|gfr|gfr-tw|gfr-head|gfr-t|gfr-x|gfr-e|gframe|outcome|tg|tt|waiting|failed|external|k-hand|nb|focus|fx|fxr|pics|pic|mini|gmini|viz|checks|vw|gins|gi-t|gi-b|pieces|stats|cross|askw|gh|tap|ts|ts-[SMLX]+|tsz|tsz-b|nh|ni|xws|xws-tip|ask|asks|gneed|gnav') },
  { id: 'group-card', kind: 'card', name: 'Group card and counts', pic: '.grp', owns: re('con|pro|img|gap|no|region|strip|off|grp|goal|ogoal|oimg|ogrid|ofig|ocap|brief|counts|int|kv|set|les|a|facts|ctx|dq|att|qpic|ex|three|two|me|steps|done|map|node|lines|sel|sec|rows|row|main|side|body|col|ov|phead|ptabs|pr|pane|rail|rail-q|fold|nosheet|gsheet|sheet|split|res|filters|day|act|who|lane|tr|cyc|idr|tkt|tk|tt|nq|ni|upd-notes') },
  { id: 'rail-row', kind: 'row', name: 'Rail row and list row', pic: '.rail .row', owns: re('rail|it|it2|cd|r|row|gt-row|hrow|hdesc|hout|heta|hidea|hname|hx-nm|lrow|lgrp|lhist|lbar|lmain|ltree|ltn|rmrow|rmrows|rmk|chev|nums|ln|fin|stale|tx') },
  { id: 'ticket-pane', kind: 'panel', name: 'Ticket and report pane', pic: '.pane', owns: re('pane|pane2|p2-[a-z]+|gside|gside-tools|rep|rp|rbusy|rtl|tlm|building|approval|imh|imt|wn|ra|tv-main|tv-side|tv-cols|tv-qa|tv-note|tv-voice|qdoc|qdoc-h|qdoc-t|qver|old|replaced|qsub|md|md-t|rn-ol|rn-pg|rn-next|needs-sum|ns-top|ns-kinds|ns-facts|ns-[a-z]+|upd|in|lc-[a-z]+|lead|pe-[a-z]+') },
  { id: 'step-panel', kind: 'panel', name: 'Step panel', pic: '.oc-tk-tip', owns: re('lx|part-lit|lx-(?!pk)[a-z0-9-]+|tall|cur|bg|none|miss') },
  { id: 'pick-panel', kind: 'panel', name: 'Pick panel', pic: '.lx-pk', owns: re('lx-pk(-[a-z]+)*|image|video|doc|text') },
  { id: 'proof-chart', kind: 'chart', name: 'Proof chart', pic: '.pc-host', owns: re('pc-[a-z]+|lx-c|lx-cd|lx-ch|lx-ct2|lx-cx|lx-axis|lx-bar|lx-days|lx-duel|lx-ends|lx-it') },
  { id: 'question', kind: 'panel', name: 'Question and answer', pic: '.qdoc', owns: re('q[a-z]*|pg[a-z]+|qsec|qans|qbody|qtext|qnode|qprev|qmore|qasked|qft|qmic|qpics|qnote|qcmd|qcmds|qcode|qcopy|qscroll|qnav|qstep|qtools|qsubmit|qvid|qm|qd|qopts|ql|qx|qadd|qbox|msg|answer|ganswer|npos|pcount|listen|bars|opts|rq') },
  { id: 'attachment', kind: 'row', name: 'Attachment and voice note', pic: '.atchip', owns: re('at[a-z]+|pdf|new|vn|vrec|pft|vrow|vplay|vwave|vtime|vtr|vgrow|vdot|soon|athead|atmsg|attool|attb') },
  // ---- screens ----
  { id: 'home-view', kind: 'screen', name: 'Home view', pic: '.wshome', owns: re('wshome|hbg|hglow|hg-[a-d]|hhero|htitle|hsub|hpulse|hcta|hl|hgrip|hx[a-z-]*|signs|units|lit|ug-hchip|hold|undated|area|was|moved|bent|use|try|zoom|pan|drag|tbtn|home|gl|now|will|stopped|running|wait') },
  { id: 'graph-view', kind: 'screen', name: 'Graph canvas and tools', pic: '.graph', owns: re('graph|gbar|gz|crumb|gbody|gcanvas|painted|gskel|gsk-[a-z]+|gfind[a-z-]*|gmeasure|gfloat|over-tools|gbeacon|vsep|garr|garr-m|garr-in|gframe-btn|gopt|gopt-m|gsplit|multi|gundo|gempty|gt|gl|gnow|gtabs|gtab|gh|gsws|gfr|tight|edit|add|ts[a-zA-Z-]*|ghead|nowrap|alt|lband|lhead|lid|lv|lanes|gtitle|signs|dw|fh|ne|nw|se|n|s|e|w|hdl|aft|cmp|drag|noroom') },
  { id: 'meter', kind: 'chart', name: 'Machine meters', pic: '.hx-track', owns: re('mtr[a-z-]*|mc|mc-[a-z]+|mtr|gmtrs|chart|cool|hot|ink|free|hatch|live|faint|gneed|ug-meter|hx-bar|hx-track|hx-axis|hx-plot|hx-scale|hx-units|hx-uleft|hx-wsteps|hx-wstep') },
  { id: 'chart', kind: 'chart', name: 'Chart and plan calendar', pic: '[data-chart]', owns: re('pl-[a-z]+|s-waiting|s-done|s-stopped|fc|fc-[a-z]+|rn-bd[a-z-]*|rn-fh|good|after-you|after-stop|late|stopped|tipbox|zero|gl|now|plot') },
  { id: 'learning-view', kind: 'screen', name: 'Learning view', pic: '.lrn', owns: re('lrn|lchips|ltree|lsheet|lcrumb|lev|proposed|kept|retired|lrow|lhist|lmain|lbar|lgrp|level|tx|lrn|rlrn') },
  { id: 'setup-view', kind: 'screen', name: 'Setup guide', pic: '.set', owns: re('set|st-[a-z-]+|sp-[a-z-]+|us-[a-z-]+|tpick|tlogo|tl|tn|tmenu|tmono|trec|sm|idle|err|warn|st|stat|asks|live') },
  { id: 'new-goal', kind: 'screen', name: 'New goal box', pic: '.nw', owns: re('nw|nw-[a-z-]+|soon[a-z-]*|goal-empty|empty|nw-say-p|sk|port|ghostw') },
  { id: 'tour', kind: 'overlay', name: 'Welcome tour', pic: '.tour', owns: re('tour[a-z-]*|tl|tr|bl|br|l|t|b|r|tour-e|end|sk|big|wait|past|on|err|tour-boot') },
  { id: 'whats-new', kind: 'overlay', name: 'What is new', pic: '.wn-page', owns: re('wn-[a-z]+|wn|wn-corner|wn-thumb|wn-pic|wn-cw|wn-x|wn-of') },
  { id: 'urgent', kind: 'badge', name: 'Urgent mark and lane', pic: '.ug-lane', owns: re('ug-[a-z]+|ug-bolt|ug-id|ug-urgent|ug-mk|ug-host|ug-pop|ug-run|ug-hot|ug-wait|ug-fx|hrow|use|res|ug-r|ug-f|ug-o|ug-j|ug-s|ug-t|ug-sp|ug-nm|ug-hd|ug-eta|ug-n|ug-meter|ug-cells|ug-cell') },
  { id: 'update', kind: 'overlay', name: 'Update window', pic: '.upd', owns: re('upd[a-z-]*|upd-[a-z]+|mm-ver|busy') },
  { id: 'chat', kind: 'panel', name: 'Chat', pic: '.chat', owns: re('chat|of-chat|chat-wait|msg|me|saved|qchat(-[a-z]+)?|cp|cp-[a-z]+|agent') },
  { id: 'paused', kind: 'screen', name: 'Paused and empty screens', pic: '.paused', owns: re('paused|down|empty|center|calm|inbox|hd|dmark|zero|gempty|us-empty|wn-none|f') },
  { id: 'resize', kind: 'layout', name: 'Resize edge', pic: '.rz-hot', owns: re('rz-edge|rz-drag|rz-hot|panning|nosheet|sr') },
];
// Two versions of one part, both kept as they are. Named, never merged.
export const PAIRS = [
  { part: 'button', a: '.btn', b: '.tbtn', note: 'the page button and the small toolbar button of the graph and home views' },
  { part: 'chip', a: '.chip', b: '.p2-chip', note: 'the filter chip and the state chip of the side pane' },
  { part: 'cell', a: '.c', b: '.tb-cell', note: 'the ticket cell and the cell of the bar menu' },
  { part: 'paused', a: '.empty', b: '.gempty', note: 'the empty line of a list and the empty line of the graph' },
  { part: 'dialog', a: '.dialog', b: '.tmodal', note: 'the keys dialog and the wide ticket window' },
];
