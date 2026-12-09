// Shared shadow DOM shell for the contrast and accessibility results, and the
// badge and card positioning both panels use.
globalThis.pageContrast ??= {};
globalThis.pageContrast.createResultsPanel = function (root) {
  root.innerHTML = `
    <style>
      aside,#localResult,.compact,#resumeResults{color-scheme:light dark}
      :host{
        --surface:#fff;--sunken:#f2f2f7;--bar:#f9f9fb;--bar-line:#d1d1d6;--text:#1c1c1e;--muted:#6c6c70;--border:#7c7c80;--frame:#c6c6c8;--divider:#e5e5ea;
        --accent:#0066cc;--on-accent:#fff;--focus:#0066cc;--chevron:#7c7c80;--shadow:#0000002e;--fill:#0066cc;--fill-hover:#005bb7;--fill-line:#0066cc;--on-fill:#fff;
        --head:#f9f9fb;--head-text:#1c1c1e;--head-sub:#6c6c70;--close-text:#1c1c1e;--close-line:#7c7c80;--close-hover:#e8e8ed;--close-focus:#0066cc;
        --fail-bg:#fde8ea;--fail:#b0000e;--pass-bg:#e3f5e8;--pass:#1e7a34;--review-bg:#fff1e0;--review:#a82c00;--exempt-bg:#f2f2f7;--exempt:#48484a}
      @media(prefers-color-scheme:dark){:host{
        --surface:#1c1c1e;--sunken:#2c2c2e;--bar:#232325;--bar-line:#38383a;--text:#f5f5f7;--muted:#98989f;--border:#8e8e93;--frame:#48484a;--divider:#38383a;
        --accent:#409cff;--on-accent:#000;--focus:#409cff;--chevron:#98989f;--shadow:#0009;--fill-hover:#0071e3;--fill-line:#409cff;
        --head:#232325;--head-text:#f5f5f7;--head-sub:#98989f;--close-text:#f5f5f7;--close-line:#8e8e93;--close-hover:#2c2c2e;--close-focus:#409cff;
        --fail-bg:#3a1517;--fail:#ff6961;--pass-bg:#10301a;--pass:#30d158;--review-bg:#3a2508;--review:#ffb340;--exempt-bg:#2c2c2e;--exempt:#c7c7cc}}
      *{box-sizing:border-box}
      [hidden]{display:none!important}
      aside,#localResult{color:var(--text);background:var(--surface);font:14px/1.45 system-ui,"Segoe UI",sans-serif;overflow-wrap:anywhere}
      button,select,summary{font:inherit;cursor:pointer}
      button,select{background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:5px 9px}
      :focus-visible{outline:3px solid var(--focus);outline-offset:2px}
      aside{position:absolute;z-index:2;pointer-events:auto;right:12px;bottom:12px;width:min(416px,calc(100% - 24px));max-height:min(600px,68vh);
        display:flex;flex-direction:column;border:1px solid var(--frame);border-radius:12px;overflow:hidden;box-shadow:0 8px 28px var(--shadow)}
      .panel-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--head);color:var(--head-text);border-bottom:1px solid var(--divider);padding:11px 14px}
      h2{font-size:19px;line-height:1.2;margin:0;letter-spacing:-.02em}
      #scopeCount{font-size:13px;color:var(--head-sub);margin-top:3px}
      #close{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;min-width:84px;background:var(--surface);color:var(--close-text);font-weight:700;border:1px solid var(--close-line)}
      #close:hover{background:var(--close-hover)}
      #close:focus-visible{outline-color:var(--close-focus)}
      #close span{font:24px/1 system-ui}
      #panelBody{min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;padding:12px 14px}
      #profile{color:var(--muted);font-size:13px;font-weight:600}
      #statusFilters{display:flex;flex-wrap:wrap;gap:5px;margin:9px 0 12px}
      #statusFilters button{font-size:13px;font-weight:600;min-height:32px;padding:4px 10px;border-radius:16px}
      #statusFilters button[aria-pressed=true]{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}
      #options{margin:0 0 12px;border-block:1px solid var(--divider)}
      #options>summary{padding:8px 0;font-weight:600}
      #settings{padding-bottom:10px;color:var(--muted);font-size:13px}
      #settings>*{margin:4px 0}
      .tools{font-size:13px;margin:0 0 9px;display:flex;align-items:center;flex-wrap:wrap;gap:6px}
      .finding{display:grid;grid-template-columns:24px minmax(0,1fr);align-items:start;gap:4px;border-bottom:1px solid var(--divider)}
      .finding input{width:20px;height:20px;align-self:start;margin:10px 2px;accent-color:var(--accent)}
      .finding summary,.missing summary{display:flex;align-items:center;gap:7px;min-height:40px;padding:5px 2px;list-style:none}
      .finding summary::-webkit-details-marker,.missing summary::-webkit-details-marker{display:none}
      .finding summary::before,.missing summary::before{content:"";width:6px;height:6px;flex:none;border:solid var(--chevron);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
      .finding details[open]>summary::before,.missing[open]>summary::before{transform:rotate(45deg)}
      .name{flex:1;min-width:0}
      .state{flex:none;font-size:12px;font-weight:700;padding:2px 6px;border:1px solid transparent;border-radius:4px;white-space:nowrap}
      .state[data-status=Fail]{background:var(--fail-bg);color:var(--fail)}.state[data-status=Pass]{background:var(--pass-bg);color:var(--pass)}
      .state[data-status="Review needed"]{background:var(--review-bg);color:var(--review)}.state[data-status=Exempt]{background:var(--exempt-bg);color:var(--exempt)}
      p{white-space:pre-line;margin:4px 0 10px}
      .finding p,.missing p,.icon-group p{font-size:13px;padding:8px;background:var(--sunken);border-radius:5px}
      .finding p a,.missing p a{color:inherit;text-decoration:underline}
      .icon-group{padding:6px 0;border-bottom:1px solid var(--divider)}
      .icon-group button{margin:2px}
      .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
      .copy-bar{flex:none;display:flex;align-items:end;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:8px 14px;background:var(--bar);border-top:1px solid var(--bar-line)}
      .copy-bar label{display:grid;gap:2px;font-size:13px;color:var(--muted)}
      .copy-bar select{max-width:100%;font-size:13px}
      #copy{background:var(--fill);border-color:var(--fill-line);color:var(--on-fill);font-weight:400}#copy:hover:not(:disabled){background:var(--fill-hover)}
      #copyFeedback:empty{position:absolute}#copyFeedback:not(:empty){width:100%;font-size:13px}
      @media(max-width:480px){
        /* Reserve reading space as text grows. A tall copy bar scrolls within its row. */
        aside{right:6px;bottom:6px;width:calc(100% - 12px);max-height:calc(100dvh - 12px);
          display:grid;grid-template-rows:auto minmax(min(4lh,30dvh),1fr) minmax(min(2lh,20dvh),max-content);
          overflow:auto;overscroll-behavior:contain}
        #close{flex:none;white-space:nowrap}
        #close span{display:none}
        .copy-bar{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9em),1fr));overflow:auto}
        .copy-bar label{min-width:0}.copy-bar select{width:100%}#copyFeedback{grid-column:1/-1}
        .panel-head,#panelBody,.copy-bar{padding-inline:10px}
      }
      @media(max-height:460px){aside{max-height:calc(100% - 16px)}.panel-head{padding-block:5px}.copy-bar{padding-block:4px}}
      @media(max-height:256px){aside{display:block;overflow:auto;overscroll-behavior:contain}#panelBody,.copy-bar{overflow:visible}}
      /* Status symbols repeat the status word visually; the empty alternative text keeps
         screen readers from announcing them twice. */
      .state::before,.badge::before,#statusFilters button[data-status]::before{font-weight:800;margin-right:.3em}
      .state[data-status=Fail]::before,.badge.fail::before,#statusFilters [data-status=fail]::before,#statusFilters [data-status=Fail]::before{content:"✕" / ""}
      .state[data-status="Review needed"]::before,.badge.review::before,#statusFilters [data-status=review]::before,#statusFilters [data-status="Review needed"]::before{content:"!" / ""}
      .state[data-status=Pass]::before,.badge.pass::before,#statusFilters [data-status=pass]::before,#statusFilters [data-status=Pass]::before{content:"✓" / ""}
      .state[data-status=Exempt]::before,.badge[data-status=Exempt]::before,.badge.exempt::before,#statusFilters [data-status=Exempt]::before,#statusFilters [data-status=exempt]::before{content:"–" / ""}
      .state[data-status="Not tested"]::before,.badge.untested::before,#statusFilters [data-status=untested]::before{content:"?" / ""}
      @media(forced-colors:active){#close,.state{border:1px solid ButtonText}#statusFilters button[aria-pressed=true]{outline:2px solid Highlight;outline-offset:-3px}}
      .badge{position:absolute;z-index:1;pointer-events:auto;font:bold 10px system-ui;min-width:24px;min-height:24px;padding:2px;border:1px solid #667;border-radius:0}
      .open-location{min-width:24px;min-height:32px}
      .badge.fail{background:#ae1b30;color:white}.badge.pass{background:#06724e;color:white}.badge.review{background:#ffe28a;color:#342900}
      .badge:focus{z-index:3}
      .badge:focus-visible{outline:3px solid white;outline-offset:0;box-shadow:0 0 0 6px #151515,inset 0 -3px 0 currentColor}
      @media(forced-colors:active){
        .badge:focus-visible{forced-color-adjust:none;background:ButtonFace;color:ButtonText;border-color:ButtonText;outline-color:ButtonFace;box-shadow:0 0 0 6px ButtonText,inset 0 -3px 0 ButtonText}
      }
      :host([data-hide-boxes]) .outline,:host([data-hide-boxes]) .badge{display:none}
      :host([data-page-focus]) .outline,:host([data-page-focus]) .badge,:host([data-frame-focus]) .outline,:host([data-frame-focus]) .badge{display:none}
      #resumeResults{position:fixed;right:6px;top:6px;z-index:5;pointer-events:auto;min-height:36px}
      .outline{position:absolute;pointer-events:auto;cursor:pointer;background:transparent;--ink:#06724e}
      .outline.fail{--ink:#c02737}.outline.review{--ink:#997000}
      .outline i{position:absolute;background:var(--ink);forced-color-adjust:none}
      .top,.bottom{left:0;right:0;height:2px}.left,.right{top:0;bottom:0;width:2px}.top,.left{top:0;left:0}.bottom{bottom:0}.right{right:0}
      #localResult{position:absolute;z-index:4;pointer-events:auto;width:min(340px,96vw);max-height:min(46vh,340px);overflow:auto;overscroll-behavior:contain;padding:10px;background:Canvas;color:CanvasText;border:2px solid CanvasText;border-radius:6px;box-shadow:0 2px 10px #0004}
      #localResult p{margin:6px 0}#localResult select{max-width:100%}.local-head{display:flex;justify-content:space-between;align-items:center;gap:8px}.local-head button{min-width:32px;min-height:32px}
    </style>
    <aside aria-labelledby="panelTitle">
      <header class="panel-head"><div><h2 id="panelTitle" tabindex="-1">Contrast results</h2><div id="scopeCount"></div></div>
        <button type="button" id="close" aria-label="Close results"><span aria-hidden="true">×</span> Close</button></header>
      <div id="panelBody">
        <div id="profile"></div><div id="statusFilters" role="group" aria-label="Filter findings by status"></div>
        <div class="tools">
          <button id="toggleBoxes">Hide boxes</button></div>
        <details id="options"><summary>Display options and scan details</summary><div id="settings"></div></details>
        <div id="findings"></div><p id="empty" hidden>No findings match this filter.</p>
      </div>
      <footer class="copy-bar"><button id="copy">Copy results</button><span id="copyFeedback" role="status"></span></footer>
    </aside>`;
};

// Place numbered badges above their targets, with room for nearby badges.
globalThis.pageContrast ??= {};
globalThis.pageContrast.badgePosition = function (badge, rect, placed) {
  const width = badge.offsetWidth,
    height = badge.offsetHeight;
  const x = Math.max(0, Math.min(innerWidth - width, rect.left));
  let y = Math.max(0, rect.top - height);
  const overlaps = () =>
    placed.some(b => x < b.right && x + width > b.left && y < b.bottom && y + height > b.top);
  if (height) {
    while (y >= height && overlaps()) y -= height;
    if (overlaps()) {
      y = Math.min(innerHeight - height, rect.bottom);
      while (y + 2 * height <= innerHeight && overlaps()) y += height;
    }
    placed.push({ left: x, right: x + width, top: y, bottom: y + height });
  }
  return { x, y };
};

globalThis.pageContrast ??= {};

globalThis.pageContrast.positionResultCard = function (card, r) {
  const w = card.offsetWidth,
    h = card.offsetHeight,
    gap = 6;
  let x = r.left,
    y = r.bottom + gap;
  if (r.right + gap + w <= innerWidth) {
    x = r.right + gap;
    y = r.top;
  } else if (r.left - gap >= w) {
    x = r.left - gap - w;
    y = r.top;
  } else if (y + h > innerHeight && r.top >= h + gap) y = r.top - h - gap;
  card.style.left = Math.max(0, Math.min(x, innerWidth - w)) + 'px';
  card.style.top = Math.max(0, Math.min(y, innerHeight - h)) + 'px';
};
