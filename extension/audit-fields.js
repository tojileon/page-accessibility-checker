// Field evidence is collected in the same axe tree as the other semantic checks.
(() => {
  const compact = value => (value || '').replace(/\s+/g, ' ').trim();
  const fields =
    'input,select,textarea,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=searchbox],[role=combobox],[role=spinbutton],[role=slider],[role=listbox],[role=checkbox],[role=switch],[role=radio],[role=menuitemcheckbox],[role=menuitemradio],[role=option]';
  const quote = value => '“' + value + '”';

  function nearbyText(el, dom) {
    const root = el.getRootNode();
    const descriptions = new Set(
      ['aria-describedby', 'aria-errormessage'].flatMap(attr =>
        compact(el.getAttribute(attr))
          .split(' ')
          .filter(Boolean)
          .map(id => root.getElementById(id))
      )
    );
    const candidates = new Set();
    const box = el.getBoundingClientRect();
    function inspect(node) {
      if (!node) return;
      const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      if (!element || !dom.isVisibleOnScreen(element)) return;
      let rect;
      if (node.nodeType === Node.TEXT_NODE) {
        const range = document.createRange();
        range.selectNodeContents(node);
        rect = range.getBoundingClientRect();
      } else {
        if (
          !element.matches('label,span,div,p,strong,b,td,th') ||
          element.matches(fields) ||
          element.querySelector(fields + ',button,a,legend,label[for]') ||
          element.closest('[role=alert],[role=status],legend') ||
          (element.control && element.control !== el)
        )
          return;
        rect = element.getBoundingClientRect();
      }
      if ([...descriptions].some(desc => desc && (desc.contains(node) || node.contains(desc))))
        return;
      const dx = Math.max(0, rect.left - box.right, box.left - rect.right);
      const dy = Math.max(0, rect.top - box.bottom, box.top - rect.bottom);
      if (!rect.width || !rect.height || dx > 64 || dy > 48 || (dx && dy)) return;
      const text = compact(node.nodeType === Node.TEXT_NODE ? node.data : element.innerText);
      if (text && text.length <= 100) {
        const target = element.localName === 'label' && element.htmlFor;
        candidates.add(
          quote(text) +
            (target && !element.control ? ' (label for ' + quote(target) + ' has no control)' : '')
        );
      }
    }
    // Inspect immediate neighbours, including a short run of single-child wrappers.
    let child = el;
    for (let depth = 0; child && depth < 3; depth++) {
      const adjacent = direction => {
        let node = child[direction];
        while (
          node &&
          (node.nodeType === Node.COMMENT_NODE ||
            (node.nodeType === Node.TEXT_NODE && !compact(node.data)))
        )
          node = node[direction];
        return node;
      };
      const before = adjacent('previousSibling');
      const after = adjacent('nextSibling');
      inspect(before);
      inspect(after);
      if (before || after || !child.parentElement?.matches('div,span,td,th')) break;
      child = child.parentElement;
    }
    return [...candidates];
  }

  function inspect(el, v) {
    const { dom, text, aria } = globalThis.axe.commons;
    const root = el.getRootNode();
    let name = compact(text.accessibleTextVirtual(v));
    const labels = Array.from(el.labels || []).filter(label => label.control === el);
    const captions = [];
    const references = [];
    const visibleRefs = [];
    const issues = [];
    if (el.hasAttribute('aria-labelledby') && !compact(el.getAttribute('aria-labelledby')))
      issues.push('aria-labelledby is empty');
    const hasOtherField = node =>
      Array.from(node.querySelectorAll(fields)).some(field => field !== el && !el.contains(field));
    let privateName = labels.some(hasOtherField);
    for (const label of labels) {
      const caption = globalThis.wcagControls.visibleLabelText(label, el);
      if (caption) {
        captions.push(
          quote(caption) + (label.hasAttribute('for') ? ' (label for)' : ' (wrapping label)')
        );
      }
    }
    const ids = compact(el.getAttribute('aria-labelledby')).split(' ').filter(Boolean);
    for (const id of ids) {
      const target = root.getElementById(id);
      if (!target) {
        references.push('#' + id + ' (missing)');
        issues.push('#' + id + ' is missing');
        continue;
      }
      if (root.querySelectorAll('#' + CSS.escape(id)).length > 1)
        issues.push('#' + id + ' is ambiguous (duplicate ID)');
      const privateTarget = (target !== el && target.matches(fields)) || hasOtherField(target);
      privateName ||= privateTarget;
      const contribution = compact(
        text.accessibleText(target, { inLabelledByContext: true, startNode: v })
      );
      const visible = dom.isVisibleOnScreen(target);
      const caption =
        visible &&
        !privateTarget &&
        target !== el &&
        globalThis.wcagControls.visibleLabelText(target, el);
      if (caption) {
        captions.push(quote(caption) + ' (aria-labelledby #' + id + ')');
        visibleRefs.push({ target, caption });
      }
      references.push(
        '#' +
          id +
          ' ' +
          (privateTarget
            ? '(field text withheld)'
            : contribution
              ? quote(contribution)
              : '(empty)') +
          (visible ? '' : ' (hidden)')
      );
      if (!contribution) issues.push('#' + id + ' contributes no text');
    }

    let source = 'source uncertain';
    if (name) {
      if (ids.length && compact(aria.arialabelledbyText(v)) === name) source = 'aria-labelledby';
      else if (compact(el.getAttribute('aria-label')) === name) source = 'aria-label';
      else if (labels.length && compact(text.labelText(v)) === name) source = 'HTML label';
      else if (compact(text.subtreeText(v)) === name) source = 'control text';
      else if (compact(el.getAttribute('placeholder')) === name) source = 'placeholder';
      else if (compact(el.getAttribute('title')) === name) source = 'title';
    }
    // In Chrome an HTML text field's title takes precedence over its placeholder.
    // The bundled axe name calculation tries these two fallbacks in reverse order.
    if (source === 'placeholder' && el.matches('input,textarea') && compact(el.title)) {
      source = 'title';
      name = compact(el.title);
    }
    if (
      source === 'control text' &&
      !el.matches('input,select,textarea,[contenteditable],[role=textbox],[role=searchbox]')
    ) {
      const caption = globalThis.wcagControls.visibleLabelText(el, null);
      if (caption) captions.push(quote(caption) + ' (control text)');
    }
    const candidates = captions.length ? [] : nearbyText(el, dom);
    const evidence = [
      name
        ? 'Accessible name ' +
          (privateName ? '(field text withheld)' : quote(name)) +
          ' from ' +
          source +
          '.'
        : 'Accessible name is empty.',
      captions.length
        ? 'Linked visible caption: ' + captions.join(', ') + '.'
        : 'No linked visible caption found.',
      references.length && 'aria-labelledby targets: ' + references.join(', ') + '.',
      issues.length && 'Reference check: ' + issues.join('; ') + '.',
      candidates.length &&
        'Possible nearby caption: ' +
          candidates.join(', ') +
          '. Confirm which text labels this field.'
    ]
      .filter(Boolean)
      .join(' ');
    let fix;
    if (issues.length) {
      fix =
        'Repair aria-labelledby so it points to the intended labels. Each referenced ID must be unique and identify text that contributes to the name.';
    } else if (candidates.length || !name) {
      const label = candidates.length
        ? 'Confirm which nearby text labels the field. If none of it does, add a descriptive visible label.'
        : 'Add a descriptive visible label.';
      const association = el.matches('input,select,textarea')
        ? 'Associate the label with the control by matching the label’s for attribute to the control’s id, or by wrapping the control in the label.'
        : 'Use aria-labelledby to point the control to the visible label’s id.';
      fix = label + ' ' + association;
    }
    return {
      name: privateName ? '' : name,
      evidence,
      fix,
      privateName,
      referenceCaption: visibleRefs.map(ref => ref.caption).join(' '),
      singleReference: !issues.length && visibleRefs.length === 1 ? visibleRefs[0].target : null,
      review: Boolean(candidates.length || issues.length)
    };
  }

  globalThis.wcagFields = { fields, inspect };
})();
