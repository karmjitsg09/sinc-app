import { codeLanguage } from '@sinc/shared';
import type { HighlighterCore, ThemedToken } from 'shiki/core';

/** One file per grammar, fetched when somebody needs it. */
const GRAMMARS = {
  abap: () => import('@shikijs/langs/abap'),
  ada: () => import('@shikijs/langs/ada'),
  ahk2: () => import('@shikijs/langs/ahk2'),
  'angular-html': () => import('@shikijs/langs/angular-html'),
  apache: () => import('@shikijs/langs/apache'),
  apex: () => import('@shikijs/langs/apex'),
  applescript: () => import('@shikijs/langs/applescript'),
  asm: () => import('@shikijs/langs/asm'),
  astro: () => import('@shikijs/langs/astro'),
  awk: () => import('@shikijs/langs/awk'),
  bat: () => import('@shikijs/langs/bat'),
  bicep: () => import('@shikijs/langs/bicep'),
  blade: () => import('@shikijs/langs/blade'),
  c: () => import('@shikijs/langs/c'),
  clojure: () => import('@shikijs/langs/clojure'),
  cmake: () => import('@shikijs/langs/cmake'),
  cobol: () => import('@shikijs/langs/cobol'),
  coffee: () => import('@shikijs/langs/coffee'),
  'common-lisp': () => import('@shikijs/langs/common-lisp'),
  cpp: () => import('@shikijs/langs/cpp'),
  crystal: () => import('@shikijs/langs/crystal'),
  csharp: () => import('@shikijs/langs/csharp'),
  css: () => import('@shikijs/langs/css'),
  csv: () => import('@shikijs/langs/csv'),
  cypher: () => import('@shikijs/langs/cypher'),
  d: () => import('@shikijs/langs/d'),
  dart: () => import('@shikijs/langs/dart'),
  diff: () => import('@shikijs/langs/diff'),
  docker: () => import('@shikijs/langs/docker'),
  dotenv: () => import('@shikijs/langs/dotenv'),
  elixir: () => import('@shikijs/langs/elixir'),
  elm: () => import('@shikijs/langs/elm'),
  erb: () => import('@shikijs/langs/erb'),
  erlang: () => import('@shikijs/langs/erlang'),
  fish: () => import('@shikijs/langs/fish'),
  'fortran-free-form': () => import('@shikijs/langs/fortran-free-form'),
  fsharp: () => import('@shikijs/langs/fsharp'),
  gdscript: () => import('@shikijs/langs/gdscript'),
  gherkin: () => import('@shikijs/langs/gherkin'),
  gleam: () => import('@shikijs/langs/gleam'),
  glsl: () => import('@shikijs/langs/glsl'),
  go: () => import('@shikijs/langs/go'),
  graphql: () => import('@shikijs/langs/graphql'),
  groovy: () => import('@shikijs/langs/groovy'),
  handlebars: () => import('@shikijs/langs/handlebars'),
  haskell: () => import('@shikijs/langs/haskell'),
  hcl: () => import('@shikijs/langs/hcl'),
  hlsl: () => import('@shikijs/langs/hlsl'),
  html: () => import('@shikijs/langs/html'),
  http: () => import('@shikijs/langs/http'),
  ini: () => import('@shikijs/langs/ini'),
  java: () => import('@shikijs/langs/java'),
  javascript: () => import('@shikijs/langs/javascript'),
  jinja: () => import('@shikijs/langs/jinja'),
  json: () => import('@shikijs/langs/json'),
  json5: () => import('@shikijs/langs/json5'),
  jsonc: () => import('@shikijs/langs/jsonc'),
  jsx: () => import('@shikijs/langs/jsx'),
  julia: () => import('@shikijs/langs/julia'),
  kotlin: () => import('@shikijs/langs/kotlin'),
  kusto: () => import('@shikijs/langs/kusto'),
  latex: () => import('@shikijs/langs/latex'),
  less: () => import('@shikijs/langs/less'),
  liquid: () => import('@shikijs/langs/liquid'),
  lua: () => import('@shikijs/langs/lua'),
  make: () => import('@shikijs/langs/make'),
  markdown: () => import('@shikijs/langs/markdown'),
  matlab: () => import('@shikijs/langs/matlab'),
  mdx: () => import('@shikijs/langs/mdx'),
  mermaid: () => import('@shikijs/langs/mermaid'),
  mojo: () => import('@shikijs/langs/mojo'),
  move: () => import('@shikijs/langs/move'),
  nginx: () => import('@shikijs/langs/nginx'),
  nim: () => import('@shikijs/langs/nim'),
  nix: () => import('@shikijs/langs/nix'),
  nushell: () => import('@shikijs/langs/nushell'),
  'objective-c': () => import('@shikijs/langs/objective-c'),
  ocaml: () => import('@shikijs/langs/ocaml'),
  pascal: () => import('@shikijs/langs/pascal'),
  perl: () => import('@shikijs/langs/perl'),
  php: () => import('@shikijs/langs/php'),
  plsql: () => import('@shikijs/langs/plsql'),
  powershell: () => import('@shikijs/langs/powershell'),
  prisma: () => import('@shikijs/langs/prisma'),
  prolog: () => import('@shikijs/langs/prolog'),
  proto: () => import('@shikijs/langs/proto'),
  pug: () => import('@shikijs/langs/pug'),
  puppet: () => import('@shikijs/langs/puppet'),
  python: () => import('@shikijs/langs/python'),
  r: () => import('@shikijs/langs/r'),
  racket: () => import('@shikijs/langs/racket'),
  razor: () => import('@shikijs/langs/razor'),
  regexp: () => import('@shikijs/langs/regexp'),
  rescript: () => import('@shikijs/langs/rescript'),
  rst: () => import('@shikijs/langs/rst'),
  ruby: () => import('@shikijs/langs/ruby'),
  rust: () => import('@shikijs/langs/rust'),
  sass: () => import('@shikijs/langs/sass'),
  scala: () => import('@shikijs/langs/scala'),
  scheme: () => import('@shikijs/langs/scheme'),
  scss: () => import('@shikijs/langs/scss'),
  shellscript: () => import('@shikijs/langs/shellscript'),
  solidity: () => import('@shikijs/langs/solidity'),
  sparql: () => import('@shikijs/langs/sparql'),
  sql: () => import('@shikijs/langs/sql'),
  stata: () => import('@shikijs/langs/stata'),
  stylus: () => import('@shikijs/langs/stylus'),
  svelte: () => import('@shikijs/langs/svelte'),
  swift: () => import('@shikijs/langs/swift'),
  'system-verilog': () => import('@shikijs/langs/system-verilog'),
  tcl: () => import('@shikijs/langs/tcl'),
  terraform: () => import('@shikijs/langs/terraform'),
  toml: () => import('@shikijs/langs/toml'),
  tsx: () => import('@shikijs/langs/tsx'),
  twig: () => import('@shikijs/langs/twig'),
  typescript: () => import('@shikijs/langs/typescript'),
  v: () => import('@shikijs/langs/v'),
  vb: () => import('@shikijs/langs/vb'),
  verilog: () => import('@shikijs/langs/verilog'),
  vhdl: () => import('@shikijs/langs/vhdl'),
  viml: () => import('@shikijs/langs/viml'),
  vue: () => import('@shikijs/langs/vue'),
  vyper: () => import('@shikijs/langs/vyper'),
  wasm: () => import('@shikijs/langs/wasm'),
  wgsl: () => import('@shikijs/langs/wgsl'),
  xml: () => import('@shikijs/langs/xml'),
  yaml: () => import('@shikijs/langs/yaml'),
  zig: () => import('@shikijs/langs/zig'),
};

const THEME = 'github-dark-default'; // code is on black in every theme of the site
let core: Promise<HighlighterCore> | undefined;

// The WebAssembly engine: the one in plain JavaScript needs half a second for a line of C++, on every key pressed.
async function start(): Promise<HighlighterCore> {
  const [{ createHighlighterCore }, { createOnigurumaEngine }] = await Promise.all([import('shiki/core'), import('shiki/engine/oniguruma')]);
  return createHighlighterCore({ themes: [import('@shikijs/themes/github-dark-default')], langs: [], engine: createOnigurumaEngine(import('shiki/wasm')) });
}

export type Highlight = (code: string) => ThemedToken[][];

/** What colours code in this language, or null for plain text and languages this version does not know. */
export async function loadHighlight(languageId: string): Promise<Highlight | null> {
  const grammar = codeLanguage(languageId)?.grammar;
  if (!grammar) return null;
  core ??= start();
  // A chunk that did not arrive may arrive next time.
  const highlighter = await core.catch((err) => {
    core = undefined;
    throw err;
  });
  await highlighter.loadLanguage(GRAMMARS[grammar as keyof typeof GRAMMARS]());
  return (code) => highlighter.codeToTokensBase(code, { lang: grammar, theme: THEME, tokenizeMaxLineLength: 2000 });
}
