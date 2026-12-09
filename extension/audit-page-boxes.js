// Numbered page boxes for every located finding. The panel passes its live state
// (host, root, panel, compact, activeBadge) and card callbacks through `ui`.
(() => {
  const { node, button, frameChain, inTopViewport, markerTarget, filterOptions, matchesStatus } =
    globalThis.wcagUi.dom;
  const { locationName } = globalThis.wcagUi.report;
  // With identical-check reuse on (the default, and for results saved before the
  // setting was recorded), a finding at several locations shows one box at its
  // first visible location, labelled with the count. Turning reuse off shows every location.
  const grouped = group => group.check?.reuse !== false && group.locations.length > 1;
  function addPageBoxes(ui, groups) {
    const targets = new Map();
    for (const group of groups) {
      for (const [index, finding] of group.locations.entries()) {
        const element = markerTarget(finding);
        if (
          !element ||
          element === element.ownerDocument.documentElement ||
          element === element.ownerDocument.body
        )
          continue;
        if (!targets.has(element)) targets.set(element, []);
        targets.get(element).push({ group, index });
        group.hasBox = true;
      }
    }
    let filter = 'all';
    const layer = node('div');
    ui.root.append(layer);
    const boxes = new Map();
    // Every shown occurrence at each element, in finding order.
    const elements = new Map();
    const rects = new Map();
    const inViewport = new Set();
    let events, pending, mutationTimer, intersections, resizes, changes;
    function makeBox(element, { group, index }) {
      const status = group.finding.status;
      const box = node('div');
      box.className = 'outline finding-box ' + status;
      box.dataset.status = status;
      // A region or tree can enclose many controls with findings of their own.
      // Keep its badge clickable and let clicks inside its outline reach the children.
      if (
        ['region', 'tree', 'widget', 'table'].includes(group.check.id) &&
        element.childElementCount
      )
        box.style.pointerEvents = 'none';
      for (const side of ['top', 'right', 'bottom', 'left']) {
        const edge = node('i');
        edge.className = side;
        box.append(edge);
      }
      const badge = button(
        group.number +
          ' ' +
          filterOptions[status] +
          (grouped(group) ? ' ×' + group.locations.length : ''),
        () => {
          if (badge === ui.activeBadge) {
            ui.closeBadgeCard(true);
            return;
          }
          ui.closeBadgeCard();
          const component = group.details.closest('.aria-component');
          if (component) component.open = true;
          group.details.open = true;
          group.populate();
          if (group.select) {
            group.select.selectedIndex = index;
            group.select.dispatchEvent(new Event('change'));
          }
          ui.activeBadge = badge;
          badge.setAttribute('aria-expanded', 'true');
          ui.displayEvidence(group, index);
          ui.compact.classList.add('from-box');
          globalThis.pageContrast?.positionResultCard(ui.compact, box.getBoundingClientRect());
          ui.compact.querySelector('.local-head button').focus({ preventScroll: true });
        },
        'badge ' + status
      );
      badge.setAttribute('aria-haspopup', 'dialog');
      badge.setAttribute('aria-expanded', 'false');
      badge.setAttribute(
        'aria-label',
        badge.textContent + ' · ' + locationName(group.locations[index], index)
      );
      box.onclick = event => {
        if (!badge.contains(event.target)) badge.click();
      };
      box.append(badge);
      box.occurrence = { group, index };
      return box;
    }
    function removeBox(element) {
      const removed = boxes.get(element);
      if (ui.activeBadge && removed?.contains(ui.activeBadge))
        ui.closeBadgeCard(ui.compact.contains(ui.root.activeElement), ui.panel);
      removed?.remove();
      boxes.delete(element);
    }
    function paint(entries, source) {
      if (source !== intersections) return;
      for (const { target: element, intersectionRect: bounds, isIntersecting } of entries) {
        // Keep transparent and edge-touching targets eligible for the next paint.
        if (isIntersecting) inViewport.add(element);
        else inViewport.delete(element);
        const chain = frameChain(element);
        if (
          !elements.has(element) ||
          !element.isConnected ||
          !chain ||
          !bounds.width ||
          !bounds.height ||
          !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        ) {
          rects.delete(element);
          removeBox(element);
          continue;
        }
        rects.set(element, inTopViewport(element, chain, bounds));
      }
      // A grouped finding claims one visible element: the one with its open card,
      // else its first location not already claimed by an earlier finding.
      const active = [...boxes].find(([, box]) => box.contains(ui.activeBadge));
      const claimed = new Map();
      const holder = new Map();
      if (active && grouped(active[1].occurrence.group)) {
        claimed.set(active[1].occurrence.group, active[0]);
        holder.set(active[0], active[1].occurrence.group);
      }
      for (const group of groups) {
        if (!grouped(group) || claimed.has(group)) continue;
        let choice, fallback;
        for (const element of rects.keys()) {
          const occurrence = elements.get(element).find(o => o.group === group);
          if (!occurrence) continue;
          if (!fallback || occurrence.index < fallback.index) fallback = { element, ...occurrence };
          if (!holder.has(element) && (!choice || occurrence.index < choice.index))
            choice = { element, ...occurrence };
        }
        const pick = choice || fallback;
        if (!pick) continue;
        claimed.set(group, pick.element);
        if (!holder.has(pick.element)) holder.set(pick.element, group);
      }
      for (const [element, rect] of rects) {
        // Show this element's first finding that is either ungrouped or claims it.
        const occurrence = elements
          .get(element)
          .find(({ group }) => !grouped(group) || claimed.get(group) === element);
        let box = boxes.get(element);
        if (
          box &&
          (box.occurrence.group !== occurrence?.group || box.occurrence.index !== occurrence?.index)
        ) {
          removeBox(element);
          box = null;
        }
        if (!occurrence) continue;
        if (!box) {
          box = makeBox(element, occurrence);
          boxes.set(element, box);
          layer.append(box);
        }
        Object.assign(box.style, {
          left: rect.x + 'px',
          top: rect.y + 'px',
          width: rect.width + 'px',
          height: rect.height + 'px'
        });
      }
      const placed = [];
      for (const box of boxes.values()) {
        const rect = box.getBoundingClientRect();
        const badge = box.lastElementChild;
        const { x, y } = globalThis.pageContrast?.badgePosition(badge, rect, placed);
        badge.style.left = x - rect.left + 'px';
        badge.style.top = y - rect.top + 'px';
        if (badge === ui.activeBadge) globalThis.pageContrast?.positionResultCard(ui.compact, rect);
      }
    }
    // A fully visible target can move without crossing an intersection threshold.
    // Request fresh, scrollport-clipped rectangles after scroll or layout changes.
    function refresh() {
      if (pending || !intersections) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        // Offscreen targets stay registered. Chrome reports when they enter the viewport.
        for (const element of inViewport) {
          intersections.unobserve(element);
          intersections.observe(element);
        }
      });
    }
    function start() {
      elements.clear();
      for (const [element, available] of targets) {
        const shown = available.filter(
          ({ group }) =>
            group.checked && group.visible !== false && matchesStatus(filter, group.finding.status)
        );
        if (shown.length) elements.set(element, shown);
      }
      layer.hidden = false;
      if (!elements.size) return;
      intersections = new IntersectionObserver(paint);
      resizes = new ResizeObserver(refresh);
      changes = new MutationObserver(records => {
        if (mutationTimer || !records.some(record => record.target !== ui.host)) return;
        // Live text and arbitrary CSS attribute selectors can both move targets.
        // Batch mutation-only refreshes while keeping scroll and resize frame-aligned.
        mutationTimer = setTimeout(() => {
          mutationTimer = 0;
          refresh();
        }, 80);
      });
      events = new AbortController();
      const options = { capture: true, passive: true, signal: events.signal };
      const scopes = new Set([document]);
      for (const element of elements.keys()) {
        intersections.observe(element);
        resizes.observe(element);
        for (const member of [element, ...(frameChain(element) || [])]) {
          for (let current = member; current; current = current.getRootNode().host)
            scopes.add(current.getRootNode());
        }
      }
      for (const scope of scopes) {
        scope.addEventListener('scroll', refresh, options);
        scope.defaultView?.addEventListener('resize', refresh, options);
        changes.observe(scope, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true
        });
      }
    }
    function stop() {
      ui.closeBadgeCard();
      events?.abort();
      intersections?.disconnect();
      intersections = null;
      resizes?.disconnect();
      changes?.disconnect();
      clearTimeout(mutationTimer);
      mutationTimer = 0;
      cancelAnimationFrame(pending);
      pending = 0;
      inViewport.clear();
      rects.clear();
      boxes.clear();
      layer.replaceChildren();
      layer.hidden = true;
    }
    const toggle = ui.root.querySelector('#toggleBoxes');
    toggle.hidden = !targets.size;
    toggle.onclick = () => {
      if (layer.hidden) start();
      else stop();
      toggle.textContent = layer.hidden ? 'Show boxes' : 'Hide boxes';
    };
    start();
    return {
      stop,
      layer,
      refresh,
      update(status = filter) {
        filter = status;
        if (!layer.hidden) {
          stop();
          start();
        }
      }
    };
  }
  globalThis.wcagUi ??= {};
  globalThis.wcagUi.addPageBoxes = addPageBoxes;
})();
