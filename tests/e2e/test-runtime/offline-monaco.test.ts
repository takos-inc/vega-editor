import {test, expect, type Page} from '@playwright/test';
import {HomePage} from '../page-objects/home-page';

async function blockExternal(page: Page) {
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === new URL(test.info().project.use.baseURL as string).origin) {
      return route.continue();
    }
    return route.abort();
  });
}

test('bundled editor validates JSON and renders a chart without external requests', async ({page}) => {
  await blockExternal(page);

  const home = new HomePage(page);
  await home.goto();
  await expect(home.specEditor).toBeVisible();

  const spec = JSON.stringify({
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    data: {
      values: [
        {category: 'A', value: 3},
        {category: 'B', value: 5},
      ],
    },
    mark: 'bar',
    encoding: {
      x: {field: 'category', type: 'nominal'},
      y: {field: 'value', type: 'quantitative'},
    },
  });
  await home.typeInEditor(spec);
  await home.expectVisualizationToHaveContent();

  const editorReady = await page.evaluate(() => {
    const monaco = (window as any).monaco;
    const model = monaco.editor.getModels()[0];
    return {
      value: model?.getValue(),
      language: model?.getLanguageId(),
      schemaCount: monaco.languages.json.jsonDefaults.diagnosticsOptions.schemas.length,
    };
  });
  expect(editorReady.value).toBe(spec);
  expect(editorReady.language).toBe('json');
  expect(editorReady.schemaCount).toBeGreaterThan(0);

  await page.evaluate(() => {
    const monaco = (window as any).monaco;
    monaco.editor
      .getModels()[0]
      .setValue('{"$schema":"https://vega.github.io/schema/vega-lite/v6.json","mark":"not-a-mark"}');
  });
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const monaco = (window as any).monaco;
        return monaco.editor.getModelMarkers({owner: 'json'}).length;
      }),
    )
    .toBeGreaterThan(0);

  const completions = await page.evaluate(async () => {
    const monaco = (window as any).monaco;
    const model = monaco.editor.getModels()[0];
    const text = '{"$schema":"https://vega.github.io/schema/vega-lite/v6.json","ma';
    model.setValue(text);
    const getWorker = await monaco.languages.json.getWorker();
    const worker = await getWorker(model.uri);
    const result = await worker.doComplete(model.uri.toString(), {line: 0, character: text.length});
    return result.items.map((item: {label: string}) => item.label);
  });
  expect(completions).toContain('mark');
});

const missingFromOldRelease = 'bar_aggregate_sort_by_encoding';
const missingItem = (page: Page) =>
  page.locator('.modal .item').filter({has: page.locator(`.img[style*="${missingFromOldRelease}.vl.png"]`)});

test('loads a previously missing menu example and renders its local data', async ({page}) => {
  await blockExternal(page);
  const home = new HomePage(page);
  await home.goto();
  await home.openExamples();
  await expect(missingItem(page)).toBeVisible();

  const catalogResponse = page.waitForResponse((response) => response.url().endsWith('/spec/vega-lite/catalog.json'));
  await missingItem(page).click();
  const response = await catalogResponse;
  expect(response.status()).toBe(200);
  const catalog = await response.json();
  await expect.poll(() => home.getEditorContent()).toBe(catalog[missingFromOldRelease]);
  await home.expectVisualizationToHaveContent();
  const imageResponse = await page.request.get(
    new URL(`images/examples/vl/${missingFromOldRelease}.vl.png`, page.url()).toString(),
  );
  expect(imageResponse.status()).toBe(200);
});

test('rejects an invalid catalog without replacing the current draft', async ({page}) => {
  await blockExternal(page);
  await page.route('**/spec/vega-lite/catalog.json', (route) =>
    route.fulfill({status: 200, contentType: 'text/html', body: '<html>not a catalog</html>'}),
  );
  const home = new HomePage(page);
  await home.goto();
  const draft = '{"$schema":"https://vega.github.io/schema/vega-lite/v6.json","mark":"point"}';
  await home.typeInEditor(draft);
  await home.openExamples();
  const catalogResponse = page.waitForResponse((response) => response.url().endsWith('/spec/vega-lite/catalog.json'));
  await missingItem(page).click();
  await (await catalogResponse).finished();
  await page.waitForTimeout(1400);
  expect(await home.getEditorContent()).toBe(draft);
});

test('does not replace a draft edited while a catalog response is delayed', async ({page}) => {
  await blockExternal(page);
  let release: (() => void) | undefined;
  let requestStarted: (() => void) | undefined;
  const started = new Promise<void>((resolve) => {
    requestStarted = resolve;
  });
  await page.route('**/spec/vega-lite/catalog.json', async (route) => {
    requestStarted?.();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.continue();
  });
  const home = new HomePage(page);
  await home.goto();
  await home.openExamples();
  await missingItem(page).click();
  await started;
  const draft = '{"$schema":"https://vega.github.io/schema/vega-lite/v6.json","mark":"line"}';
  await home.typeInEditor(draft);
  const catalogResponse = page.waitForResponse((response) => response.url().endsWith('/spec/vega-lite/catalog.json'));
  release?.();
  await (await catalogResponse).finished();
  await page.waitForTimeout(100);
  await expect.poll(() => home.getEditorContent()).toBe(draft);
});

test('shows a recovery message if the editor bundle fails to load', async ({page}) => {
  await blockExternal(page);
  await page.route(/\/assets\/editor\.api-[^/]+\.js$/, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByText('The editor could not start. Please reload this page to try again.')).toBeVisible();
});
