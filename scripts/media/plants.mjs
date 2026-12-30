// Planted faults, put in the run by the harness and never in the app: each must turn its case red, so a run that stays green with one of
// them in place cannot see that fault. `html` changes the page the server gives, `state` the faults the server holds at the start of each case.
// `says` is what the red row must say, so a case that is red for another reason does not count as seeing the planted fault.
//   late            every file waits for the first click (the pictures arrive after the click)             -> loaded-before-click
//   no-placeholder  a picture has no box until it has loaded, and files are slow                              -> opened-at-once
//   squeezed        an option is cut to a thin strip                                                          -> options-in-reach
const inject = css => html => html.replace('</head>', `<style>${css}</style></head>`);
export const PLANTS = {
  late: { case: 'loaded-before-click', says: /pictures were there in the first frame/, html: h => h, state: s => { s.gate = true; s.clicked = false; } },
  'no-placeholder': {
    case: 'opened-at-once', says: /have no place in the first frame/,
    html: html => html.replace('</head>', '<style>img[src*="/api/blobs/"]:not(.__ok){width:0!important;height:0!important;min-width:0!important;min-height:0!important;border:0!important}</style><script>addEventListener("load",e=>e.target.classList&&e.target.classList.add("__ok"),true)</script></head>'),
    state: s => { s.delay = 600; },
  },
  squeezed: { case: 'options-in-reach', says: /is squeezed/, html: inject('.qopts [role=radio],.qopts [role=checkbox],.plist [role=checkbox]{max-height:14px!important;overflow:hidden!important}'), state: () => {} },
};
