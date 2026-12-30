const { chromium } = require('playwright-core');
const path = require('node:path');
const output = process.env.HAOSHANG_SHOTS;
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch();
  try {
    for (let width of [1440, 2560])
      for (let deviceScaleFactor of [1.25, 1.5, 1]) {
        const p = await browser.newPage({
          viewport: { width, height: width === 1440 ? 900 : 1440 },
          deviceScaleFactor,
        });
        p.setDefaultTimeout(5000);
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        p.on('console', (m) => {
          if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 160));
        });
        const L = (s) => p.locator(s).first(),
          click = (name) => p.getByRole('button', { name, exact: true }).first().click();
        const wait = async () => {
          await p.evaluate(() => document.fonts.ready.then(() => true));
          await p.waitForTimeout(340);
        };
        const shot = async (n) => {
          await wait();
          const over = await p.evaluate(() =>
            Array.from(
              document.querySelectorAll(
                'body,.toolbar,.desk-tools,.desk>section,.row,.tabs,.journal,.home,.workspace,.modal-panel,.return-group,.app-main',
              ),
            )
              .filter((e) => e.scrollWidth > e.clientWidth + 2)
              .map((e) => e.className),
          );
          assert.deepEqual(over, [], n);
          if (output && deviceScaleFactor === 1.25)
            await p.screenshot({
              path: path.join(output, n + width + '.jpg'),
              quality: 75,
              scale: 'css',
            });
        };
        await p.goto(process.env.HAOSHANG_URL || 'http://127.0.0.1:5137/');
        await L('.home h1').waitFor();
        await p.waitForTimeout(650);
        await shot('home');
        assert(
          await p.evaluate(
            () =>
              Math.abs(
                document.querySelector('.emblem').getBoundingClientRect().left -
                  document.querySelector('.home h1').getBoundingClientRect().left,
              ) < 0.1,
          ),
        );
        let max = 0;
        for (let i of [0, 2, 3, 1]) {
          await p.locator('.nav-item').nth(i).click();
          await wait();
          const delta = await p.evaluate(() => {
            const rect = (s) => document.querySelector(s).getBoundingClientRect(),
              a = rect('.nav-item.active'),
              b = rect('.nav-ink');
            return Math.max(
              Math.abs(a.left - b.left),
              Math.abs(a.right - b.right),
              Math.abs(a.bottom - b.bottom),
            );
          });
          max = Math.max(max, delta);
          assert(delta < 0.04, 'ink ' + delta);
          if (i === 2) await shot('notes');
          if (i === 3) await shot('hall');
        }
        await click('看白话与注解');
        await L('.unfold .source-credit').waitFor();
        await shot('reader');
        assert.equal(await p.locator('.source-credit').count(), 2);
        await click('读懂这一段');
        await L('.ruby-glossary').waitFor();
        await shot('studio');
        const gaps = await p.evaluate(() => {
          const r = (s) => document.querySelector(s).getBoundingClientRect();
          return [
            r('.return-title').left - r('.return-button').right,
            r('.ruby-glossary dd+dd').left - r('.ruby-glossary dd').right,
            r('.desk-tools').height,
          ];
        });
        console.log(width, deviceScaleFactor, max, gaps, errors);
        assert(gaps[0] >= 12 && gaps[1] >= 16);
        assert((await L('.reference-body').innerText()).includes('濠上通俗白话（参考整理）'));
        await click('名家对照');
        const txt = await L('.reference-body').innerText();
        assert(
          txt.includes('陈鼓应 · 《庄子今注今译》') &&
            txt.includes('方勇 · 《庄子》译注（中华书局）'),
        );
        await click('章旨与详解');
        const t = await L('.reference-body').innerText();
        assert((await p.locator('.reference-body strong').count()) > 0);
        assert(!t.includes('**') && t.includes('濠上逐字精注与章旨'));
        await click('双栏专注');
        await shot('double');
        assert((await L('.reference-body').innerText()).includes('濠上逐字精注与章旨'));
        await click('返回研读');
        await click('设置');
        await shot('settings');
        await p.keyboard.press('Escape');
        await click('课件讲堂');
        await click('继续备课');
        await shot('slides');
        await click('播放并共享');
        await L('.toolbar strong').waitFor();
        await shot('present');
        assert.deepEqual(errors, []);
        await p.close();
      }
  } finally {
    await browser.close();
  }
})();
