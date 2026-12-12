// Result rows in the accessibility results panel: one summary per finding, with its
// locations, evidence and fix filled in the first time the row is opened.
globalThis.wcagUi ??= {};
(() => {
  let locationDetailId = 0;
  // ui: { pageBoxes (current page boxes), showLocation(group, index) }
  globalThis.wcagUi.addFindingRows = ui => {
    const { node, button, filterOptions } = globalThis.wcagUi.dom;
    const { locationName, manualLine, references, verification } = globalThis.wcagUi.report;
    const components = globalThis.wcagUi.components;

    function drawComponent(section) {
      const box = node('details');
      box.className = 'aria-component';
      const summary = node('summary');
      const name = node('strong', components.headingParts(section.component));
      const count = node('span');
      const explanation = node('div');
      summary.append(name, count);
      box.append(summary, explanation);
      let previous;
      section.update = () => {
        const visible = section.groups.filter(group => group.visible);
        box.hidden = !visible.length;
        const signature = visible.map(group => group.number).join(',');
        if (signature === previous) return;
        previous = signature;
        const issues = components.issues(visible);
        const failures = issues.filter(issue => issue.status === 'fail').length;
        const reviews = issues.length - failures;
        count.textContent = [
          failures && `${failures} confirmed ${failures === 1 ? 'issue' : 'issues'}`,
          reviews && `${reviews} to review`
        ]
          .filter(Boolean)
          .join(' · ');
        explanation.replaceChildren();
        for (const issue of issues) {
          explanation.append(node('p', components.ruleLine(issue)));
          for (const [label, value] of components.lines(issue, true)) {
            const line = node('p');
            line.append(
              node('strong', label + ': '),
              Array.isArray(value) ? node('span', value) : value
            );
            explanation.append(line);
          }
          explanation.append(ui.issueActions(issue.groups));
        }
        if (visible.length) explanation.append(node('strong', 'Rule evidence'));
      };
      return box;
    }

    function drawFinding(group) {
      const { check, finding } = group;
      const row = node('div');
      const box = node('details');
      group.details = box;
      const summary = node('summary');
      const info = globalThis.wcagUi.tickets.advice({ ...finding, check: check?.id });
      const title = node('span', finding.titleParts || info.problem || check?.label);
      if (group.locations.length > 1 && !finding.iconKey)
        title.append(' ×' + group.locations.length);
      title.className = 'name';
      title.prepend(group.number + '. ');
      const state = node('span', filterOptions[finding.status]);
      state.className = 'state';
      state.dataset.status = state.textContent;
      summary.append(title, ' ', state);
      box.append(summary);
      row.className = group.hasBox ? 'finding' : 'unmarked';
      if (group.hasBox) {
        const checkbox = node('input');
        checkbox.type = 'checkbox';
        group.checkbox = checkbox;
        checkbox.checked = group.checked;
        checkbox.setAttribute('aria-label', 'Show box for ' + title.textContent);
        checkbox.onchange = () => {
          group.touched = true;
          group.checked = checkbox.checked;
          ui.pageBoxes.update();
        };
        row.append(checkbox);
      } else box.className = 'missing';
      row.append(box);
      group.populate = () => {
        if (box.childElementCount === 1) populateFinding(group);
      };
      box.addEventListener('toggle', () => {
        if (box.open) group.populate();
      });
      return row;
    }

    function populateFinding(group) {
      const { check, finding, locations, details: box } = group;
      if (group.manualResult) {
        const advice = globalThis.wcagUi.tickets.manualAdvice(group.manualResult);
        box.append(
          node('p', manualLine(group.manualResult)),
          node('p', advice.impact),
          node('p', 'Fix: ' + advice.fix),
          node('p', 'Verify: ' + advice.verify),
          ui.issueActions([group])
        );
        return;
      }
      const description = node(
        'p',
        [
          check.label,
          finding.criterion,
          `${locations.length} location${locations.length === 1 ? '' : 's'}`
        ]
          .filter(Boolean)
          .join(' · ')
      );
      description.className = 'scope';
      box.append(description);
      let select;
      if (locations.length > 1) {
        const label = node('label', 'Location');
        select = node('select');
        group.select = select;
        select.setAttribute('aria-label', 'Location');
        const detail = node('p');
        detail.id = 'location-detail-' + ++locationDetailId;
        const updateDetail = () => {
          const item = locations[select.selectedIndex];
          const parts = item.labelParts;
          detail.hidden = !select.selectedOptions[0].hasAttribute('data-mixed');
          if (detail.hidden) select.removeAttribute('aria-describedby');
          else {
            globalThis.wcagLanguage.render(detail, parts);
            select.setAttribute('aria-describedby', detail.id);
          }
        };
        locations.forEach((item, i) => {
          const quoted = (item.labelParts || []).filter(part => typeof part !== 'string');
          const languages = new Set(quoted.map(part => part.lang));
          const hasEnglish = item.labelParts?.some(
            part => typeof part === 'string' && /[a-z]/i.test(part)
          );
          if (hasEnglish) languages.add('en');
          // Native options expose one language. The accompanying location text
          // preserves individual spans when a location contains multiple languages.
          const multipleLanguages = languages.size > 1;
          const option = new Option(
            multipleLanguages ? `Location ${i + 1}` : `${i + 1}. ${locationName(item, i)}`,
            String(i)
          );
          if (multipleLanguages) option.setAttribute('data-mixed', '');
          else if (quoted.length) option.lang = quoted[0].lang;
          select.add(option);
        });
        select.addEventListener('change', updateDetail);
        updateDetail();
        label.append(select);
        box.append(label, detail);
      } else box.append(node('p', finding.labelParts || locationName(finding, 0)));
      if (locations.some(f => f.element || f.selector)) {
        const show = button(
          'Show on page',
          () => {
            const i = Number(select?.value || 0);
            ui.showLocation(group, i);
          },
          'open-location'
        );
        show.setAttribute('aria-haspopup', 'dialog');
        group.show = show;
        box.append(show);
      }
      const advice = globalThis.wcagUi.tickets.advice({ ...finding, check: check.id });
      const actionable = ['fail', 'review', 'untested'].includes(finding.status);
      if (actionable && !finding.component) box.append(node('p', advice.impact));
      if (advice.guide) {
        const [question, pass, fail] = advice.guide;
        box.append(node('p', question + '\nPass if: ' + pass + '\nFail if: ' + fail));
        const controls = node('div');
        controls.className = 'ticket-actions';
        const label = node('label', 'Observation for this location (omit personal details)');
        const note = node('textarea');
        note.maxLength = 500;
        label.append(note);
        controls.append(label);
        const current = () => locations[Number(select?.value || 0)];
        function refresh() {
          note.value = current().review?.note || '';
          for (const b of controls.querySelectorAll('button'))
            b.setAttribute('aria-pressed', String(current().review?.status === b.textContent));
        }
        for (const verdict of ['Pass', 'Fail', 'Not applicable']) {
          controls.append(
            button(verdict, async () => {
              current().review = {
                status: verdict,
                note: note.value.trim(),
                time: new Date().toISOString()
              };
              refresh();
              try {
                await ui.saveReview();
                ui.announce('Tester verdict recorded. Automated evidence retained.');
              } catch {
                ui.announce(
                  'Verdict recorded for this page only. Copy the report before reloading.'
                );
              }
            })
          );
        }
        select?.addEventListener('change', refresh);
        refresh();
        box.append(controls);
      }
      if (finding.evidence) {
        const evidence = node('p', locations[0].evidence || finding.evidence);
        select?.addEventListener('change', () => {
          evidence.textContent = locations[select.selectedIndex]?.evidence || finding.evidence;
        });
        evidence.className = 'evidence';
        if (actionable && !(check.id === 'field' && finding.status === 'review')) {
          const toggle = button('Technical evidence', () => {
            evidence.hidden = !evidence.hidden;
            toggle.setAttribute('aria-expanded', String(!evidence.hidden));
          });
          toggle.setAttribute('aria-expanded', 'false');
          evidence.hidden = true;
          box.append(toggle);
        }
        box.append(evidence);
      }
      const c = finding.contrast;
      if (c?.foreground && c?.background) {
        const tools = node('div');
        tools.className = 'contrast-tools';
        const swatch = (fg, bg) => {
          const outer = node('span');
          outer.className = 'swatch';
          outer.setAttribute('aria-hidden', 'true');
          outer.style.backgroundColor = bg;
          const inner = node('i');
          inner.style.backgroundColor = fg;
          outer.append(inner);
          return outer;
        };
        const copyHex = hex =>
          button(`Copy ${hex}`, async () => {
            try {
              await navigator.clipboard.writeText(hex);
              ui.announce?.(`Copied ${hex}.`);
            } catch {
              ui.announce?.(`Color value: ${hex}`);
            }
          });
        const liveElements = () =>
          locations.map(item => globalThis.wcagUi.dom.target(item)).filter(Boolean);
        const currentRow = node('div');
        currentRow.className = 'contrast-row';
        currentRow.append(
          swatch(c.foreground, c.background),
          node(
            'span',
            `Measured: ${c.foreground} on ${c.background}` +
              (c.ratio !== undefined ? ` (${c.ratio}:1)` : '')
          )
        );
        tools.append(currentRow);
        if (c.suggestedForeground) {
          const fgRow = node('div');
          fgRow.className = 'contrast-row';
          fgRow.append(
            swatch(c.suggestedForeground.color, c.background),
            node(
              'span',
              `Suggested ${check.id === 'text' ? 'text' : 'foreground'}: ${c.suggestedForeground.color} (${c.suggestedForeground.ratio}:1)`
            ),
            copyHex(c.suggestedForeground.color)
          );
          if (check.id === 'text' && ui.togglePreview) {
            const key = `fg-${group.number}`;
            const preview = button('Preview on page', () => {
              const on = ui.togglePreview(
                key,
                liveElements(),
                'color',
                c.suggestedForeground.color
              );
              preview.setAttribute('aria-pressed', String(on));
            });
            preview.setAttribute('aria-pressed', 'false');
            fgRow.append(preview);
          }
          tools.append(fgRow);
        }
        if (c.suggestedBackground) {
          const bgRow = node('div');
          bgRow.className = 'contrast-row';
          bgRow.append(
            swatch(c.foreground, c.suggestedBackground.color),
            node(
              'span',
              `Suggested background: ${c.suggestedBackground.color} (${c.suggestedBackground.ratio}:1)`
            ),
            copyHex(c.suggestedBackground.color)
          );
          if (check.id === 'text' && ui.togglePreview) {
            const key = `bg-${group.number}`;
            const preview = button('Preview background', () => {
              const on = ui.togglePreview(
                key,
                liveElements(),
                'background-color',
                c.suggestedBackground.color
              );
              preview.setAttribute('aria-pressed', String(on));
            });
            preview.setAttribute('aria-pressed', 'false');
            bgRow.append(preview);
          }
          tools.append(bgRow);
        }
        box.append(tools);
      }
      if (finding.rule === 'inspect-table-headers') {
        const coordinate = name => {
          const label = node('label', name + ' ');
          const input = node('input');
          input.type = 'number';
          input.min = '1';
          input.value = '1';
          label.append(input);
          box.append(label);
          return input;
        };
        const row = coordinate('Row'),
          column = coordinate('Column');
        const result = node('p');
        result.setAttribute('role', 'status');
        box.append(
          button('Inspect cell', () => {
            const item = locations[Number(select?.value || 0)];
            const table = globalThis.wcagUi.dom.target(item);
            result.textContent =
              globalThis.wcagControls?.cellHeaders(
                table,
                row.valueAsNumber,
                column.valueAsNumber
              ) || 'Rerun the table check to inspect this table.';
          }),
          result
        );
      }
      if (!finding.component && finding.fix) box.append(node('p', 'Fix: ' + finding.fix));
      if (!finding.component && (finding.fix || finding.verify))
        box.append(node('p', 'Verify: ' + verification(check, finding)));
      if (actionable && !finding.component) {
        const snippet = node('p');
        const showTag = () => {
          const el = globalThis.wcagUi.dom.target(locations[Number(select?.value || 0)]);
          snippet.hidden = !el;
          snippet.textContent = el
            ? 'Observed opening tag: ' + globalThis.wcagUi.dom.openingTag(el)
            : '';
        };
        showTag();
        select?.addEventListener('change', showTag);
        box.append(snippet);
        if (locations.length > 1)
          box.append(
            node(
              'p',
              'Check whether these locations share a template or style before editing them individually.'
            )
          );
        if (advice.example)
          box.append(node('p', 'Example only, adapt to the intended behaviour: ' + advice.example));
        box.append(ui.issueActions([group]));
      }
      const links = references(finding);
      if (links.length) {
        const reference = node('p', 'Reference: ');
        links.forEach(({ criterion, url }, index) => {
          const link = node('a', 'WCAG ' + criterion);
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          if (index) reference.append(', ');
          reference.append(link);
        });
        box.append(reference);
      }
    }

    return { drawComponent, drawFinding };
  };
})();
