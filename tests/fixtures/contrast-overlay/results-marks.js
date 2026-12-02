// Numbered page boxes for contrast results: one outline and badge per finding,
// grouped repeated icons, and positioning that follows scrolling and layout.
globalThis.pageContrast ??= {};
globalThis.pageContrast.createResultMarks = function ({
  items,
  language,
  writeParts,
  repeatedIcons,
  groupIcons: initialGroupIcons,
  host,
  root,
  panel,
  findings,
  matchesStatus,
  groupToggle,
  groupInfo,
  iconName,
  titleParts,
  resultCard
}) {
  const { closeCard, selectOccurrence, placeCard, openCard } = resultCard;
  let groupIcons = initialGroupIcons;
  // Row checkboxes and badges share one id sequence.
  let locationId = 0;
  function attachOverlay(mark, label, box, summary) {
    const badge = document.createElement('button'),
      outline = document.createElement('div');
    const color = mark.status === 'Fail' ? 'fail' : mark.status === 'Pass' ? 'pass' : 'review';
    badge.className = 'badge ' + color;
    badge.dataset.status = mark.status;
    badge.textContent = label;
    badge.title = 'Open contrast result';
    badge.setAttribute('aria-haspopup', 'dialog');
    badge.setAttribute('aria-controls', 'localResult');
    badge.setAttribute('aria-expanded', 'false');
    summary.id = 'summary-' + ++locationId;
    badge.setAttribute('aria-describedby', summary.id);
    badge.onclick = () => {
      box.open = true;
      openCard(mark, summary);
    };
    const locationButton = document.createElement('button');
    locationButton.type = 'button';
    locationButton.className = 'open-location';
    const actionText = document.createElement('span');
    actionText.textContent = 'Show on page:';
    actionText.className = 'sr';
    actionText.id = 'show-' + locationId;
    locationButton.textContent = 'Show on page';
    locationButton.setAttribute('aria-labelledby', actionText.id + ' ' + summary.id);
    locationButton.setAttribute('aria-haspopup', 'dialog');
    locationButton.setAttribute('aria-controls', 'localResult');
    locationButton.setAttribute('aria-expanded', 'false');
    locationButton.onclick = () => {
      const target = mark.selected?.n || mark.members?.[0]?.n || mark.n;
      target?.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
      position();
      openCard(mark, summary, locationButton);
    };
    box.append(actionText, locationButton);
    outline.className = 'outline ' + color;
    outline.setAttribute('aria-hidden', 'true');
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const edge = document.createElement('i');
      edge.className = side;
      outline.append(edge);
    }
    outline.onclick = () => badge.click();
    root.insertBefore(outline, panel);
    root.insertBefore(badge, panel);
    Object.assign(mark, { badge, outline, locationButton });
  }
  const iconMarks = [];
  // Runs after the result rows exist: group repeated icons and wire the box toggles.
  function init() {
    if (groupIcons)
      for (const group of repeatedIcons) {
        const first = group[0],
          marker = { members: group, n: first.n };
        const box = document.createElement('details'),
          summary = document.createElement('summary'),
          info = document.createElement('p');
        const name = iconName(first.n);
        const statuses = new Set(group.map(v => v.status));
        marker.status = statuses.size === 1 ? first.status : 'Review needed';
        const iconParts =
          first.n.alt || first.n.title ? language?.quote(name, first.n) || [name] : [name];
        writeParts(summary, [...iconParts, ' ×' + group.length + ' · ' + marker.status]);
        marker.details = first.details;
        info.textContent = first.details;
        box.className = 'icon-group';
        box.append(summary, info);
        const links = [];
        for (const occurrence of group) {
          const go = document.createElement('button');
          writeParts(go, titleParts(occurrence.owner));
          go.onclick = () => {
            occurrence.owner.box.open = true;
            selectOccurrence(marker, occurrence);
            if (resultCard.activeMark !== marker) openCard(marker, summary, go);
          };
          box.append(go);
          links.push(go);
        }
        box.dataset.status = marker.status;
        findings.append(box);
        attachOverlay(marker, name + ' ×' + group.length, box, summary);
        writeParts(marker.badge, [...iconParts, ' ×' + group.length]);
        marker.filterOccurrences = () => {
          marker.members = group.filter(o => matchesStatus(o.owner.status));
          marker.selected = null;
          marker.visibleOccurrence = null;
          box.hidden = !matchesStatus(marker.status) || marker.members.length < 2;
          group.forEach((o, i) => {
            links[i].hidden = !matchesStatus(o.owner.status);
          });
          writeParts(marker.badge, [...iconParts, ' ×' + marker.members.length]);
          writeParts(summary, [...iconParts, ' ×' + marker.members.length + ' · ' + marker.status]);
        };
        iconMarks.push(marker);
      }
    groupToggle.onclick = () => {
      groupIcons = !groupIcons;
      groupToggle.textContent = groupIcons ? 'Show all control boxes' : 'Group repeated icons';
      groupInfo.hidden = !groupIcons;
      position();
    };
    const toggleBoxes = root.querySelector('#toggleBoxes');
    toggleBoxes.onclick = () => {
      const hidden = host.toggleAttribute('data-hide-boxes');
      toggleBoxes.textContent = hidden ? 'Show boxes' : 'Hide boxes';
      if (hidden) closeCard();
      else position();
    };
  }
  function position() {
    if (host.hasAttribute('data-hide-boxes')) return;
    const placed = [];
    const groupedOwners = new Set();
    if (groupIcons) {
      for (const marker of iconMarks) {
        if (marker.members.length >= 2 && matchesStatus(marker.status))
          for (const entry of marker.members) groupedOwners.add(entry.owner);
      }
    }
    function visibleRect(n, fragment) {
      if (!n.isConnected || !n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
        return null;
      const r = (fragment || n.getBoundingClientRect()).toJSON();
      function clipScrollports(e) {
        for (
          let a = e.assignedSlot || e.parentElement || e.getRootNode().host;
          a;
          a = a.assignedSlot || a.parentElement || a.getRootNode().host
        ) {
          const s = getComputedStyle(a);
          // Non-replaced inline wrappers and display:contents have no scrollport.
          if (
            (s.display === 'inline' &&
              a.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
              !a.matches('iframe,object,embed,canvas,video,img,input,select,textarea')) ||
            s.display === 'contents' ||
            (s.overflowX === 'visible' && s.overflowY === 'visible')
          )
            continue;
          const b = a.getBoundingClientRect();
          const sx = a.offsetWidth ? b.width / a.offsetWidth : 1,
            sy = a.offsetHeight ? b.height / a.offsetHeight : 1;
          if (s.overflowX !== 'visible') {
            r.left = Math.max(r.left, b.left + a.clientLeft * sx);
            r.right = Math.min(r.right, b.left + (a.clientLeft + a.clientWidth) * sx);
          }
          if (s.overflowY !== 'visible') {
            r.top = Math.max(r.top, b.top + a.clientTop * sy);
            r.bottom = Math.min(r.bottom, b.top + (a.clientTop + a.clientHeight) * sy);
          }
        }
      }
      clipScrollports(n);
      for (let win = n.ownerDocument.defaultView; win && win !== window; win = win.parent) {
        const frame = win.frameElement;
        if (!frame) break;
        const f = frame.getBoundingClientRect();
        r.top = Math.max(r.top, 0) + f.top + frame.clientTop;
        r.left = Math.max(r.left, 0) + f.left + frame.clientLeft;
        r.bottom = Math.min(r.bottom, win.innerHeight) + f.top + frame.clientTop;
        r.right = Math.min(r.right, win.innerWidth) + f.left + frame.clientLeft;
        clipScrollports(frame);
      }
      if (
        r.bottom <= r.top ||
        r.right <= r.left ||
        r.bottom <= 0 ||
        r.right <= 0 ||
        r.top >= innerHeight ||
        r.left >= innerWidth
      )
        return null;
      return r;
    }
    function itemRect(item) {
      if (item.textNodes) {
        const range = item.n.ownerDocument.createRange();
        for (const t of item.textNodes) {
          if (t.parentElement !== item.n) continue;
          range.selectNodeContents(t);
          for (const rect of range.getClientRects()) {
            const visible = visibleRect(item.n, rect);
            if (visible) return visible;
          }
        }
        return null;
      }
      const owner = visibleRect(item.n);
      if (owner && !item.iconOnly) return owner;
      for (const anchor of item.paintAnchors) {
        if (!item.n.contains(anchor)) continue;
        const ink = visibleRect(anchor);
        if (!ink) continue;
        if (
          owner &&
          ink.left < owner.right &&
          ink.right > owner.left &&
          ink.top < owner.bottom &&
          ink.bottom > owner.top
        )
          return owner;
        return ink;
      }
      return owner;
    }
    function draw(badge, outline, r) {
      badge.hidden = outline.hidden = !r;
      if (!r) return;
      const left = Math.max(0, r.left),
        top = Math.max(0, r.top);
      outline.style.left = left + 'px';
      outline.style.top = top + 'px';
      outline.style.width = Math.min(innerWidth, r.right) - left + 'px';
      outline.style.height = Math.min(innerHeight, r.bottom) - top + 'px';
      const { x, y } = globalThis.pageContrast?.badgePosition(badge, r, placed);
      badge.style.left = x + 'px';
      badge.style.top = y + 'px';
    }
    for (const item of items) {
      if (!item.n) continue;
      draw(
        item.badge,
        item.outline,
        matchesStatus(item.status) && item.check.checked && !(groupIcons && groupedOwners.has(item))
          ? itemRect(item)
          : null
      );
    }
    for (const m of iconMarks) {
      let r = null;
      if (groupIcons && m.members.length >= 2 && matchesStatus(m.status)) {
        const candidates = m.selected ? [m.selected, ...m.members] : m.members;
        for (const o of candidates) {
          if (o.owner.check.checked && (r = visibleRect(o.n))) {
            m.visibleOccurrence = o;
            break;
          }
        }
      }
      draw(m.badge, m.outline, r);
    }
    placeCard();
  }
  return { attachOverlay, position, iconMarks, init, nextLocationId: () => ++locationId };
};
