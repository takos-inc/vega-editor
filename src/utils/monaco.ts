import stringify from 'json-stringify-pretty-compact';
import {parse as parseJSONC} from 'jsonc-parser';
import type * as Monaco from 'monaco-editor';
import {mergeDeep} from 'vega-lite';
import addMarkdownProps from './markdownProps.js';

import vegaLiteSchema from 'vega-lite/vega-lite-schema.json';
import vegaSchema from 'vega/vega-schema.json';

import {loader} from '@monaco-editor/react';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker';

addMarkdownProps(vegaSchema);
addMarkdownProps(vegaLiteSchema);

const schemas = [
  {
    schema: vegaSchema,
    uri: 'https://vega.github.io/schema/vega/v6.json',
  },
  {
    schema: vegaLiteSchema,
    uri: 'https://vega.github.io/schema/vega-lite/v6.json',
  },
  {
    schema: mergeDeep({}, vegaLiteSchema, {
      $ref: '#/definitions/Config',
      definitions: {
        Config: {
          properties: {
            $schema: {
              type: 'string',
            },
          },
        },
      },
    }),
    uri: 'https://vega.github.io/schema/vega-lite/v6.json#Config',
  },
  {
    schema: {
      $schema: 'http://json-schema.org/draft-06/schema#',
      type: 'object',
    },
    uri: 'https://vega.github.io/schema/vega/v6.json#Config',
  },
];

export default async function setupMonaco() {
  // Import the ESM build so Vite can replace Monaco's bundled DOMPurify with
  // the lockfile-selected security update. The AMD min build cannot be patched
  // by a package override and must never be copied into the public assets.
  self.MonacoEnvironment = {
    getWorker(_moduleId: string, label: string) {
      return label === 'json' ? new JsonWorker() : new EditorWorker();
    },
  };
  const monacoModule = await import('monaco-editor');
  // The ESM entry exports JSON as a sibling of `languages`, whereas the AMD
  // build exposed it as `languages.json`. Keep that public shape for the app.
  const monacoApi = {
    ...monacoModule,
    languages: {...monacoModule.languages, json: monacoModule.json},
  };
  loader.config({monaco: monacoApi});
  const monaco = await loader.init();
  (window as unknown as {monaco: typeof monaco}).monaco = monaco;

  monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
    comments: 'warning',
    trailingCommas: 'warning',
    enableSchemaRequest: true,
    schemas,
    validate: true,
  });

  monaco.languages.json.jsonDefaults.setModeConfiguration({
    documentFormattingEdits: false,
    documentRangeFormattingEdits: false,
    completionItems: true,
    hovers: true,
    documentSymbols: true,
    tokens: true,
    colors: true,
    foldingRanges: true,
    diagnostics: true,
  });

  monaco.languages.registerDocumentFormattingEditProvider('json', {
    provideDocumentFormattingEdits(model: Monaco.editor.ITextModel): Monaco.languages.TextEdit[] {
      return [
        {
          range: model.getFullModelRange(),
          text: stringify(parseJSONC(model.getValue())),
        },
      ];
    },
  });
}
