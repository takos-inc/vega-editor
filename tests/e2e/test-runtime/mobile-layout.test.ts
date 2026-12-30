import {test, expect} from '@playwright/test';

const exampleName = 'bar_aggregate_sort_by_encoding';

for (const viewport of [
  {width: 320, height: 687},
  {width: 390, height: 844},
]) {
  test(`mobile ${viewport.width}px can choose an example, edit it, and see the full chart`, async ({page}) => {
    await page.setViewportSize(viewport);
    await page.route('**/*', (route) => {
      if (new URL(route.request().url()).origin === new URL(test.info().project.use.baseURL as string).origin) {
        return route.continue();
      }
      return route.abort();
    });
    await page.goto('/');
    await expect(page.locator('.monaco-editor').first()).toBeVisible();

    const examples = page.getByRole('button', {name: 'Examples'});
    await expect(examples).toBeVisible();
    const buttonBox = await examples.boundingBox();
    expect(buttonBox).not.toBeNull();
    expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(viewport.width);
    await examples.click();
    const item = page.locator('.modal .item').filter({has: page.locator(`.img[style*="${exampleName}.vl.png"]`)});
    await expect(item).toBeVisible();
    const catalogResponse = page.waitForResponse((response) => response.url().endsWith('/spec/vega-lite/catalog.json'));
    await item.click();
    expect((await catalogResponse).status()).toBe(200);

    const editorValue = () => page.evaluate(() => (window as any).monaco.editor.getModels()[0].getValue() as string);
    await expect.poll(editorValue).toContain('"sort": "-x"');
    const figure = page.locator('.chart-container svg, .chart-container canvas').first();
    await expect(figure).toBeVisible();
    const editorBox = await page.locator('.monaco-editor').first().boundingBox();
    const chartBox = await page.locator('.chart-container').boundingBox();
    const chartViewport = await page.locator('.chart-scroll').boundingBox();
    const figureBox = await figure.boundingBox();
    expect(editorBox).not.toBeNull();
    expect(chartBox).not.toBeNull();
    expect(chartViewport).not.toBeNull();
    expect(figureBox).not.toBeNull();
    expect(editorBox!.width).toBeGreaterThan(viewport.width - 20);
    expect(chartBox!.width).toBeGreaterThan(viewport.width - 20);
    expect(editorBox!.y + editorBox!.height).toBeLessThanOrEqual(chartBox!.y + 2);
    expect(figureBox!.x + figureBox!.width).toBeLessThanOrEqual(viewport.width + 2);
    expect(figureBox!.y + figureBox!.height).toBeLessThanOrEqual(chartViewport!.y + chartViewport!.height + 2);
    expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(viewport.width + 2);

    const more = page.getByRole('button', {name: 'More'});
    await more.click();

    await page.screenshot({path: `/root/dev/tmp/vega-mobile-menu-${viewport.width}.png`});
    await expect(page.locator('.right-section .settings-button')).toBeVisible();
    await more.click();

    await page.screenshot({path: `/root/dev/tmp/vega-mobile-${viewport.width}.png`});

    await page.evaluate(() => {
      const editor = (window as any).monaco.editor.getEditors()[0];
      editor.setPosition(editor.getModel().getPositionAt(editor.getValue().length));
      editor.focus();
    });
    await page.keyboard.type(' ');
    const edited = await editorValue();
    expect(edited.endsWith(' ')).toBe(true);

    await page.setViewportSize({width: 844, height: 390});
    await expect.poll(editorValue).toBe(edited);
    const landscapeEditor = await page.locator('.monaco-editor').first().boundingBox();
    const landscapeChart = await page.locator('.chart-container').boundingBox();
    const landscapeViewport = await page.locator('.chart-scroll').boundingBox();
    const landscapeFigure = await page.locator('.chart-container svg, .chart-container canvas').first().boundingBox();
    expect(landscapeEditor).not.toBeNull();
    expect(landscapeChart).not.toBeNull();
    expect(landscapeViewport).not.toBeNull();
    expect(landscapeFigure).not.toBeNull();
    expect(landscapeEditor!.x + landscapeEditor!.width).toBeLessThanOrEqual(landscapeChart!.x + 2);
    expect(landscapeFigure!.y + landscapeFigure!.height).toBeLessThanOrEqual(
      landscapeViewport!.y + landscapeViewport!.height + 2,
    );
    await page.screenshot({path: '/root/dev/tmp/vega-landscape-844.png'});
    await page.setViewportSize(viewport);
    await expect.poll(editorValue).toBe(edited);
  });
}

test('desktop retains the side by side editor and chart', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 828});
  await page.goto('/');
  await expect(page.locator('.monaco-editor').first()).toBeVisible();
  const editor = await page.locator('.monaco-editor').first().boundingBox();
  const chart = await page.locator('.chart-container').boundingBox();
  expect(editor).not.toBeNull();
  expect(chart).not.toBeNull();
  expect(editor!.x + editor!.width).toBeLessThanOrEqual(chart!.x + 2);
  await expect(page.getByRole('button', {name: 'More'})).toBeHidden();
  await expect(page.getByRole('button', {name: 'Examples'})).toBeVisible();
  await page.screenshot({path: '/root/dev/tmp/vega-desktop-1280.png'});
});
