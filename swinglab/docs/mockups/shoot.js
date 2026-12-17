// Usage: node swinglab/docs/mockups/shoot.js [name...]
// Inlines assets/icons.svg into each mock (between SPRITE markers) and takes 390x844 @2x screenshots.
const fs = require('fs'); const path = require('path'); const { chromium } = require('playwright');
const dir = __dirname; const sprite = fs.readFileSync(path.join(dir, 'assets/icons.svg'), 'utf8').trim();
const pages = ['summary', 'injury', 'chain', 'viewer', 'inbox', 'rally-hud', 'rally-result'];
const only = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  for (const name of pages) {
    if (only.length && !only.includes(name)) continue;
    const file = path.join(dir, name + '.html'); if (!fs.existsSync(file)) continue;
    let html = fs.readFileSync(file, 'utf8');
    html = html.replace(/<!--SPRITE:START-->[\s\S]*?<!--SPRITE:END-->/, `<!--SPRITE:START-->\n${sprite}\n<!--SPRITE:END-->`);
    fs.writeFileSync(file, html);
    const page = await ctx.newPage();
    await page.goto('file://' + file);
    await page.screenshot({ path: path.join(dir, 'screens', name + '.png') });              // first view (390x844)
    await page.evaluate(() => document.documentElement.classList.add('full'));
    await page.screenshot({ path: path.join(dir, 'screens', name + '-full.png'), fullPage: true }); // whole scroll
    // per-screen shots for files that hold several frames (rally-*): elements with data-shot="x" -> screens/<name>-x.png
    for (const el of await page.$$('[data-shot]')) {
      const shot = await el.getAttribute('data-shot');
      await el.screenshot({ path: path.join(dir, 'screens', `${name}-${shot}.png`) });
    }
    console.log(name, 'ok', 'h=', await page.evaluate(() => document.body.scrollHeight));
    await page.close();
  }
  await browser.close();
})();
