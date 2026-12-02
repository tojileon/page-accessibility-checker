// The contrast result card: opens beside a badge or page box, lists occurrences of a
// grouped icon, keeps page focus reachable, and closes on Escape or an outside click.
globalThis.pageContrast ??= {};
globalThis.pageContrast.createResultCard = function ({
  host,
  root,
  panel,
  writeParts,
  titleParts,
  position,
  close
}) {
  const card = document.createElement('section');
  card.id = 'localResult';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-labelledby', 'localTitle');
  card.innerHTML =
    '<div class="local-head"><strong id="localTitle"></strong><button type="button" aria-label="Close result">×</button></div><p id="localEvidence"></p><label hidden>Occurrence <select></select></label><p id="localOwner" hidden></p>';
  root.append(card);
  const dismiss = card.querySelector('button'),
    occurrences = card.querySelector('select');
  occurrences.setAttribute('aria-describedby', 'localOwner');
  let activeMark = null;
  let cardTrigger = null;
  function closeCard(restoreFocus = false) {
    if (!activeMark) return;
    const trigger = cardTrigger;
    activeMark.badge.setAttribute('aria-expanded', 'false');
    activeMark.locationButton.setAttribute('aria-expanded', 'false');
    cardTrigger = null;
    activeMark = null;
    card.hidden = true;
    if (restoreFocus && !trigger.hidden) trigger.focus({ preventScroll: true });
  }
  function selectOccurrence(marker, occurrence) {
    occurrence.owner.check.checked = true;
    marker.selected = occurrence;
    occurrence.n.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
    position();
  }
  occurrences.onchange = () => {
    if (activeMark?.members)
      selectOccurrence(activeMark, activeMark.members[occurrences.selectedIndex]);
  };
  dismiss.onclick = () => closeCard(true);
  function escapeCard(e) {
    if (e.key !== 'Escape') return;
    if (activeMark) {
      e.preventDefault();
      e.stopPropagation();
      closeCard(true);
    } else if (panel.contains(root.activeElement)) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }
  function outsideCard(e) {
    const path = e.composedPath();
    if (
      activeMark &&
      !path.includes(card) &&
      !path.includes(cardTrigger) &&
      !path.includes(activeMark.badge) &&
      !path.includes(activeMark.outline)
    )
      closeCard();
  }
  const resumeResults = document.createElement('button');
  resumeResults.id = 'resumeResults';
  resumeResults.type = 'button';
  resumeResults.textContent = 'Back to contrast results';
  resumeResults.hidden = true;
  root.append(resumeResults);
  resumeResults.onclick = () => {
    delete host.dataset.pageFocus;
    panel.hidden = false;
    resumeResults.hidden = true;
    root.querySelector('#panelTitle').focus({ preventScroll: true });
    position();
  };
  function exposePageFocus(event) {
    if (
      event.target === host ||
      event.target === document.body ||
      !(event.target instanceof Element)
    )
      return;
    const target = event.target.getBoundingClientRect();
    if (!panel.hidden) {
      const box = panel.getBoundingClientRect();
      if (
        target.right <= box.left ||
        target.left >= box.right ||
        target.bottom <= box.top ||
        target.top >= box.bottom
      )
        return;
      closeCard();
      panel.hidden = true;
      host.dataset.pageFocus = '';
      resumeResults.hidden = false;
    }
    const below = target.bottom <= innerHeight / 2;
    resumeResults.style.top = below ? 'auto' : '6px';
    resumeResults.style.bottom = below ? '6px' : 'auto';
  }
  // Direct scan.js callers may not have loaded the main accessibility panel.
  // Protect the entire embedded context in that case, including nested frames.
  function watchStandaloneFrameFocus() {
    let next = 0,
      frame;
    const removals = new MutationObserver(() => {
      if (frame && !frame.isConnected) schedule();
    });
    function update() {
      next = 0;
      let active = document.activeElement;
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      const inFrame = Boolean(active?.matches('iframe,frame'));
      if (frame !== active) {
        removals.disconnect();
        frame = inFrame ? active : null;
        if (frame) removals.observe(document, { childList: true, subtree: true });
      }
      host.inert = inFrame;
      if (inFrame) host.style.setProperty('visibility', 'hidden', 'important');
      else host.style.removeProperty('visibility');
    }
    function schedule() {
      if (!next) next = requestAnimationFrame(update);
    }
    const events = new AbortController();
    for (const type of ['blur', 'focus', 'focusin'])
      window.addEventListener(type, schedule, { capture: true, signal: events.signal });
    schedule();
    return () => {
      events.abort();
      removals.disconnect();
      cancelAnimationFrame(next);
    };
  }
  const stopFrameFocus = globalThis.wcagPanel?.watchFrameFocus
    ? globalThis.wcagPanel.watchFrameFocus(host, () => [panel, resumeResults, card])
    : watchStandaloneFrameFocus();
  document.addEventListener('focusin', exposePageFocus, true);
  window.addEventListener('keydown', escapeCard, true);
  window.addEventListener('pointerdown', outsideCard, true);
  function placeCard() {
    if (!activeMark) return;
    const hasAnchor = !activeMark.outline.hidden && !host.hasAttribute('data-hide-boxes');
    if (!hasAnchor && cardTrigger === activeMark.badge) {
      closeCard();
      return;
    }
    const occurrence = activeMark.visibleOccurrence;
    if (occurrence) {
      occurrences.selectedIndex = activeMark.members.indexOf(occurrence);
      const owner = card.querySelector('#localOwner'),
        text =
          occurrence.owner.title +
          ' · ' +
          occurrence.owner.status +
          '\n' +
          occurrence.owner.details;
      if (owner.textContent !== text)
        writeParts(owner, [
          ...titleParts(occurrence.owner),
          ' · ' + occurrence.owner.status + '\n' + occurrence.owner.details
        ]);
    }
    globalThis.pageContrast?.positionResultCard(
      card,
      (hasAnchor ? activeMark.outline : cardTrigger).getBoundingClientRect()
    );
  }
  function openCard(mark, summary, trigger = mark.badge) {
    if (activeMark === mark) {
      closeCard(true);
      return;
    }
    closeCard();
    activeMark = mark;
    cardTrigger = trigger;
    card
      .querySelector('#localTitle')
      .replaceChildren(...Array.from(summary.childNodes, child => child.cloneNode(true)));
    card.querySelector('#localEvidence').textContent = mark.details;
    card.querySelector('label').hidden = card.querySelector('#localOwner').hidden = !mark.members;
    occurrences.replaceChildren(
      ...(mark.members || []).map((o, i) => {
        const parts = titleParts(o.owner);
        const languages = new Set(parts.filter(p => typeof p !== 'string').map(p => p.lang));
        if (parts.some(p => typeof p === 'string' && /[a-z]/i.test(p))) languages.add('en');
        const option = new Option(languages.size > 1 ? 'Occurrence ' + (i + 1) : o.owner.title);
        if (languages.size === 1) option.lang = [...languages][0];
        return option;
      })
    );
    card.hidden = false;
    card.scrollTop = 0;
    mark.badge.setAttribute('aria-expanded', 'true');
    mark.locationButton.setAttribute('aria-expanded', 'true');
    placeCard();
    dismiss.focus({ preventScroll: true });
  }
  return {
    closeCard,
    selectOccurrence,
    escapeCard,
    outsideCard,
    exposePageFocus,
    stopFrameFocus,
    placeCard,
    openCard,
    get activeMark() {
      return activeMark;
    }
  };
};
