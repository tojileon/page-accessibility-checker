const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require('playwright-core');

async function checkRepeatedIconBoxes(page) {
  await page.evaluate(() => {
    document.body.innerHTML =
      '<main style="height:80px;overflow:auto"><button>First menu</button>' +
      '<button>Second menu</button><div style="height:80px"></div></main>';
  });
  const pane = page.locator('main');
  for (const reuse of [true, false]) {
    await page.evaluate(reuse => {
      const findings = [...document.querySelectorAll('main button')].map(element => ({
        element,
        label: element.textContent,
        title: 'Menu icon contrast',
        iconKey: 'menu.svg',
        status: 'fail'
      }));
      window.wcagPanel.open({ checks: [{ id: 'graphic', reuse, findings }] });
    }, reuse);
    const badges = page.locator('.finding-box:visible button.badge');
    const labels = () => badges.evaluateAll(nodes => nodes.map(node => node.ariaLabel).sort());
    const first = '1 Fail' + (reuse ? ' ×2' : '') + ' · First menu';
    const second = '1 Fail' + (reuse ? ' ×2' : '') + ' · Second menu';
    await badges.first().waitFor();
    assert.deepEqual(await labels(), reuse ? [first] : [first, second]);

    // Clip only the first copy. The badge must follow the remaining visible location.
    await pane.evaluate(el => (el.scrollTop = el.children[1].offsetTop - el.children[0].offsetTop));
    await page.getByRole('button', { name: first, exact: true }).waitFor({ state: 'hidden' });
    assert.deepEqual(await labels(), [second]);
    await pane.evaluate(el => (el.scrollTop = 0));
    await page.getByRole('button', { name: first, exact: true }).waitFor();
    assert.deepEqual(await labels(), reuse ? [first] : [first, second]);
    await page.evaluate(() => window.wcagPanel.close());
  }
}

// Repeated findings of any kind group, and two that share rows each keep a box.
async function checkSharedRowBoxes(page) {
  await page.evaluate(() => {
    document.body.innerHTML =
      '<main><button>First row</button><button>Second row</button><button>Third row</button></main>';
  });
  for (const reuse of [true, false]) {
    await page.evaluate(reuse => {
      const rows = [...document.querySelectorAll('main button')];
      const at = (element, extra) => ({
        element,
        label: element.textContent,
        status: 'fail',
        ...extra
      });
      window.wcagPanel.open({
        checks: [
          {
            id: 'graphic',
            reuse,
            findings: rows.map(row => at(row, { title: 'Row icon contrast', iconKey: 'row.svg' }))
          },
          {
            id: 'focus',
            reuse,
            findings: rows.map(row =>
              at(row, {
                title: 'No visible focus indicator found',
                rule: 'focus-indicator-missing'
              })
            )
          }
        ]
      });
    }, reuse);
    const badges = page.locator('.finding-box:visible button.badge');
    await badges.first().waitFor();
    await page.waitForFunction(
      count =>
        document
          .querySelector('[data-wcag-audit-ui]')
          .shadowRoot.querySelectorAll('.finding-box button.badge').length === count,
      reuse ? 2 : 3
    );
    const labels = await badges.evaluateAll(nodes => nodes.map(node => node.ariaLabel).sort());
    assert.deepEqual(
      labels,
      reuse
        ? ['1 Fail ×3 · First row', '2 Fail ×3 · Second row']
        : ['1 Fail · First row', '1 Fail · Second row', '1 Fail · Third row']
    );
    await page.evaluate(() => window.wcagPanel.close());
  }
}

async function run() {
  const extension = path.resolve(process.argv[2] || 'extension');
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 520 } });
    await page.setContent(
      '<style>body{margin:0}button{display:block;height:40px}body[data-shift] main{margin-left:23px}</style><span id="clock">0</span><main></main>'
    );
    for (const file of [
      ...scriptGroup('resultsOverlay', extension),
      ...scriptGroup('auditPanel', extension)
    ])
      await page.addScriptTag({ path: path.join(extension, file) });
    await page.evaluate(() => {
      const counts = { observe: 0, disconnect: 0 };
      window.boxCounts = counts;
      window.IntersectionObserver = class extends IntersectionObserver {
        observe(element) {
          counts.observe++;
          super.observe(element);
        }
        disconnect() {
          counts.disconnect++;
          super.disconnect();
        }
      };
      const list = document.querySelector('main');
      const findings = Array.from({ length: 500 }, (_, i) => {
        const element = document.createElement('button');
        element.textContent = 'Action ' + i;
        list.append(element);
        return {
          element,
          label: element.textContent,
          title: 'Named button',
          status: 'pass',
          rule: 'button-name'
        };
      });
      window.wcagPanel.open({
        title: 'Dynamic page',
        pageState: 'Default',
        checks: [{ label: 'Button names', reuse: false, findings }]
      });
    });
    const settle = () => page.evaluate(() => new Promise(resolve => setTimeout(resolve, 180)));
    assert.equal(await page.locator('.finding-box').count(), 0);
    await page.locator('#statusFilters [data-status=pass]').click();
    await page.locator('.finding-box').first().waitFor();
    await settle();
    const visible = await page.locator('.finding-box').count();
    const counts = await page.evaluate(async () => {
      const clock = document.querySelector('#clock').firstChild;
      window.boxCounts.observe = window.boxCounts.disconnect = 0;
      for (let i = 0; i < 30; i++) {
        await new Promise(requestAnimationFrame);
        clock.data = String(i);
        document.body.dataset.tick = String(i);
      }
      await new Promise(resolve => setTimeout(resolve, 180));
      return window.boxCounts;
    });
    console.log({ targets: 500, visible, mutationFrames: 30, ...counts });
    assert.ok(visible > 0 && visible < 20);
    assert.equal(counts.disconnect, 0, 'Keep offscreen targets registered across mutations');
    assert.ok(
      counts.observe < visible * 20,
      'Bound refresh work during continuous text and attribute mutations'
    );
    async function checkBox(index, expected = true) {
      await page.waitForFunction(
        ({ index, expected }) => {
          const rect = document.querySelector('main').children[index].getBoundingClientRect();
          const root = document.querySelector('[data-wcag-audit-ui]').shadowRoot;
          const found = [...root.querySelectorAll('.finding-box')].some(box => {
            const bounds = box.getBoundingClientRect();
            return (
              bounds.left === rect.left && bounds.top === rect.top && bounds.height === rect.height
            );
          });
          return found === expected;
        },
        { index, expected },
        { timeout: 4000 }
      );
    }
    await page.evaluate(() => (document.body.dataset.shift = 'yes'));
    await checkBox(0);
    await page.evaluate(() => (document.querySelector('main button').style.opacity = '0'));
    await checkBox(0, false);
    await page.evaluate(() => (document.querySelector('main button').style.opacity = '1'));
    await checkBox(0);
    await page
      .locator('main button')
      .nth(450)
      .evaluate(el => el.scrollIntoView({ block: 'center' }));
    await checkBox(450);
    await page.evaluate(() => {
      document.body.dataset.shift = 'pending';
      window.wcagPanel.close();
    });
    await settle();
    assert.equal(await page.locator('[data-wcag-audit-ui]').count(), 0);
    await checkRepeatedIconBoxes(page);
    await checkSharedRowBoxes(page);
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
