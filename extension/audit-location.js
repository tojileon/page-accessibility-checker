// "Show on page" for the accessibility results panel: the outline and badge on the
// selected element, the location card beside it, and positioning that follows the page.
globalThis.wcagUi ??= {};
// ui: { openedURL, pageBoxes, showResults(focus), announce(message),
//       closeBadgeCard(focus), selectedButton (set) }
globalThis.wcagUi.addLocationView = ui => {
  const { node, button, frameChain, inTopViewport, markerTarget, filterOptions } =
    globalThis.wcagUi.dom;
  const { locationName } = globalThis.wcagUi.report;
  let markedElement = null,
    frame = null,
    markerListeners = null;
  const observer = new ResizeObserver(queuePosition);

  const marker = node('div');
  marker.className = 'marker';
  marker.hidden = true;
  marker.setAttribute('aria-hidden', 'true');
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const edge = node('i');
    edge.className = side;
    marker.append(edge);
  }
  marker.append(node('span'));
  const compact = node('div');
  compact.className = 'compact';
  compact.hidden = true;
  const selectionLabel = node('p');
  selectionLabel.id = 'location-description';
  const back = button('Back to results', () => ui.showResults(), 'back');
  back.setAttribute('aria-describedby', selectionLabel.id);
  const head = node('div');
  head.className = 'local-head';
  const title = node('strong');
  title.id = 'localTitle';
  head.append(title);
  const dismissCard = button('×', () => ui.closeBadgeCard(true));
  dismissCard.setAttribute('aria-label', 'Close result');
  head.append(dismissCard);
  const evidence = node('p');
  evidence.className = 'local-evidence';
  compact.append(head, selectionLabel, evidence, back);

  function positionMarker() {
    frame = null;
    if (!markedElement) return;
    const chain = frameChain(markedElement);
    if (!markedElement.isConnected || !chain) {
      ui.showResults(false);
      ui.announce('The selected element changed. Run this check again.');
      return;
    }
    const rect = inTopViewport(markedElement, chain);
    Object.assign(marker.style, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`
    });
    const badge = marker.lastElementChild;
    const { x, y } = globalThis.pageContrast?.badgePosition(badge, rect, []);
    badge.style.left = x - rect.left + 'px';
    badge.style.top = y - rect.top + 'px';
    globalThis.pageContrast?.positionResultCard(compact, rect);
  }

  function queuePosition() {
    if (markedElement && !frame) frame = requestAnimationFrame(positionMarker);
  }

  function hideMarker() {
    if (frame) cancelAnimationFrame(frame);
    frame = null;
    markedElement = null;
    observer.disconnect();
    markerListeners?.abort();
    marker.hidden = true;
    compact.removeAttribute('id');
    compact.removeAttribute('role');
    compact.removeAttribute('aria-labelledby');
    compact.style.removeProperty('left');
    compact.style.removeProperty('top');
  }

  function displayEvidence(group, index) {
    const finding = group.locations[index];
    compact.hidden = false;
    compact.id = 'localResult';
    compact.setAttribute('role', 'dialog');
    compact.setAttribute('aria-labelledby', 'localTitle');
    const summary = group.details.querySelector('summary');
    compact
      .querySelector('#localTitle')
      .replaceChildren(...Array.from(summary.childNodes, n => n.cloneNode(true)));
    compact.querySelector('.local-evidence').textContent = finding.evidence || group.check.label;
    const description = [
      ...(finding.labelParts || [locationName(finding, index)]),
      ` · Location ${index + 1} of ${group.locations.length}`
    ];
    globalThis.wcagLanguage
      ? globalThis.wcagLanguage.render(selectionLabel, description)
      : selectionLabel.replaceChildren(...description);
    compact.scrollTop = 0;
  }

  function showLocation(group, index) {
    const finding = group.locations[index];
    if (ui.openedURL !== location.href) {
      ui.announce('The page address changed. Run a new scan.');
      return;
    }
    const element = markerTarget(finding);
    if (!element || !element.getClientRects().length) {
      ui.announce('This location is no longer visible. Run this check again.');
      return;
    }
    ui.closeBadgeCard();
    ui.selectedButton = group.show;
    ui.pageBoxes?.layer.style.setProperty('display', 'none');
    markedElement = element;
    ui.panel.hidden = true;
    displayEvidence(group, index);
    marker.className = 'outline marker ' + finding.status;
    marker.lastElementChild.className = 'badge ' + finding.status;
    marker.lastElementChild.textContent = group.number + ' ' + filterOptions[finding.status];
    marker.hidden = false;
    element.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
    positionMarker();
    observer.observe(element);
    markerListeners?.abort();
    markerListeners = new AbortController();
    for (const iframe of frameChain(element) || []) {
      observer.observe(iframe);
      iframe.contentWindow.addEventListener('scroll', queuePosition, {
        capture: true,
        passive: true,
        signal: markerListeners.signal
      });
    }
    compact.querySelector('.back').focus({ preventScroll: true });
  }

  return {
    marker,
    compact,
    selectionLabel,
    get marked() {
      return markedElement;
    },
    queuePosition,
    hideMarker,
    displayEvidence,
    showLocation
  };
};
