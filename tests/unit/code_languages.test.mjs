// The languages offered for code in posts: each one is really coloured, by the engine the website uses, and can be found.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHighlighterCore } from 'shiki/core';
import { createOnigurumaEngine } from 'shiki/engine/oniguruma';
import { CODE_GROUPS, CODE_LANGUAGES, codeLanguage, searchCodeLanguages } from '../../packages/shared/src/catalog/codeLanguages.ts';

const SAMPLES = {
  javascript: 'const a = async (b) => `x ${b}`; // hi', typescript: 'interface A { b: string } export const c = (d: A): number => 1;', python: 'def add(a: int) -> int:\n    """Doc"""\n    return a + 1  # hi',
  java: 'public class A { private final int b = 1; // hi\n}', c: '#include <stdio.h>\nint main(void) { return 0; }', cpp: 'template <typename T> class A { std::string b = "x"; };', csharp: 'public record A(string B) { async Task C() => await D(); }',
  go: 'package main\nfunc main() { fmt.Println("hi") }', rust: "fn main() { let mut a: Vec<u8> = vec![1]; println!(\"{}\", a[0]); }", php: '<?php\nfunction a(string $b): int { return 1; }', ruby: 'def a(b)\n  puts "x #{b}" # hi\nend',
  swift: 'func a(_ b: Int) -> String { return "x \\(b)" }', kotlin: 'data class A(val b: String)\nfun main() { println("hi") }', dart: 'void main() { final a = "x"; print(a); }', scala: 'object A extends App { val b: Int = 1 }',
  r: 'a <- function(x) { x + 1 } # hi', matlab: 'function y = a(x)\n  y = x + 1; % hi\nend', julia: 'function a(x::Int)\n  return x + 1 # hi\nend', perl: 'my $a = "x"; # hi\nprint $a;', lua: 'local function a(b) return b .. "x" end -- hi',
  elixir: 'defmodule A do\n  def b(c), do: "x #{c}"\nend', erlang: '-module(a).\nb() -> "x". % hi', haskell: 'main :: IO ()\nmain = putStrLn "hi" -- hi', clojure: '(defn a [b] (str "x" b)) ; hi', fsharp: 'let add a b = a + b // hi', ocaml: 'let rec f x = if x = 0 then 1 else x * f (x - 1) (* hi *)',
  groovy: 'def a = "x ${b}" // hi\nclass C {}', 'objective-c': '@interface A : NSObject\n@property NSString *b;\n@end', vb: 'Public Class A\n  Dim b As Integer = 1 \' hi\nEnd Class', asm: 'section .text\n  mov eax, 1 ; hi\n  ret',
  abap: 'DATA a TYPE i.\nWRITE \'hi\'.', ada: 'procedure A is\nbegin\n  null; -- hi\nend A;', apex: 'public class A { public static void b() { System.debug(\'x\'); } }', applescript: 'tell application "Finder"\n  activate\nend tell', ahk2: 'a := "x" ; hi\nMsgBox(a)',
  cobol: '       IDENTIFICATION DIVISION.\n       PROGRAM-ID. A.\n       DISPLAY "HI".', coffee: 'a = (b) -> "x #{b}" # hi', 'common-lisp': '(defun a (b) (+ b 1)) ; hi', crystal: 'def a(b : Int32)\n  puts "x" # hi\nend', d: 'import std.stdio;\nvoid main() { writeln("hi"); }',
  elm: 'module A exposing (..)\nmain = text "hi" -- hi', 'fortran-free-form': 'program a\n  integer :: b = 1 ! hi\nend program', gdscript: 'extends Node\nfunc _ready():\n\tprint("hi") # hi', gleam: 'pub fn main() {\n  let a = "x" // hi\n}', mojo: 'fn main():\n    var a = "x"  # hi', nim: 'proc a(b: int): int =\n  echo "x" # hi',
  pascal: "program A;\nbegin\n  writeln('hi'); // hi\nend.", prolog: "a(X) :- b(X), write('hi'). % hi", racket: '#lang racket\n(define (a b) (+ b 1)) ; hi', rescript: 'let a = (b: int) => "x" // hi', scheme: '(define (a b) (+ b 1)) ; hi', stata: 'generate a = 1 // hi\nregress y x', tcl: 'proc a {b} { puts "x" } ;# hi',
  v: 'fn main() {\n  println("hi") // hi\n}', zig: 'const std = @import("std");\npub fn main() void {}', html: '<a href="x">hi</a><!-- hi -->', css: '.a { color: red; /* hi */ }', scss: '$a: 1px;\n.b { &:hover { width: $a; } }', sass: '$a: 1px\n.b\n  width: $a', less: '@a: 1px;\n.b { width: @a; }', jsx: 'const A = () => <div className="x">{b}</div>;', tsx: 'const A = (p: P) => <div id="x">{p.b}</div>;',
  vue: '<template><p v-if="a">{{ b }}</p></template>\n<script setup>const a = 1</script>', svelte: '<script>let a = 1;</script>\n{#if a}<p>{a}</p>{/if}', 'angular-html': '<p *ngIf="a" (click)="b()">{{ c | date }}</p>', astro: '---\nconst a = 1;\n---\n<p>{a}</p>', handlebars: '<p>{{#if a}}{{b}}{{/if}}</p>', jinja: '{% if a %}{{ b|upper }}{% endif %}', liquid: '{% if a %}{{ b | upcase }}{% endif %}', mdx: '# Hi\n\n<A b="c" />', blade: '@if ($a)\n  <p>{{ $b }}</p>\n@endif', pug: 'div.a\n  p(b="c") hi', razor: '@model A\n<p>@Model.B</p>', erb: '<p><%= a %></p>', stylus: '.a\n  color red', twig: '{% if a %}{{ b|upper }}{% endif %}',
  sql: "SELECT a, count(*) FROM b WHERE c = 'x' -- hi", plsql: "DECLARE a NUMBER := 1;\nBEGIN dbms_output.put_line('x'); END;", graphql: 'query A($b: ID!) { c(id: $b) { d } }', cypher: "MATCH (a:B {c: 'x'}) RETURN a", kusto: 'A | where b > ago(1h) | summarize count() by c', prisma: 'model A {\n  id Int @id\n}', sparql: 'SELECT ?a WHERE { ?a a <http://x> . }',
  json: '{ "a": [1, true, "x"] }', json5: "{ a: 'x', /* hi */ b: 1 }", jsonc: '{ "a": 1 } // hi', yaml: 'a: 1 # hi\nb:\n  - "x"', toml: '[a]\nb = "x" # hi', xml: '<a b="c">hi</a>', markdown: '# Hi\n\n**bold** `code`', csv: 'a,b,c\n1,2,3', ini: '[a]\nb = c ; hi', proto: 'syntax = "proto3";\nmessage A { string b = 1; }', dotenv: 'A="x" # hi', rst: 'Title\n=====\n\n**bold** ``code``',
  shellscript: 'for a in *.txt; do echo "$a"; done # hi', powershell: 'Get-ChildItem | Where-Object { $_.Length -gt 1 } # hi', docker: 'FROM node:22\nRUN npm ci # hi\nCMD ["node"]', terraform: 'resource "a" "b" {\n  c = var.d\n}', hcl: 'a "b" {\n  c = 1 # hi\n}', nginx: 'server { listen 80; location / { root /a; } }', apache: '<VirtualHost *:80>\n  ServerName a.b\n</VirtualHost>', awk: 'BEGIN { FS = "," } { print $1 } # hi', bat: '@echo off\nREM hi\nset a=1', bicep: "param a string = 'x' // hi", fish: 'function a\n  echo "$b" # hi\nend', nushell: 'def a [b: int] { ls | where size > 1 }', puppet: "class a { file { 'b': ensure => present } }",
  solidity: 'contract A { uint256 public b = 1; // hi\n}', move: 'module a::b { public fun c(): u64 { 1 } }', vyper: '@external\ndef a() -> uint256:\n    return 1  # hi', wasm: '(module (func $a (result i32) i32.const 1))', latex: '\\section{Hi} % hi\n$a^2$', regexp: '^(?<a>[a-z]+)\\d{2,}$', make: 'all: a.o\n\t$(CC) -o a a.o # hi', cmake: 'project(A)\nadd_executable(a main.c) # hi', nix: '{ pkgs }: { a = "x"; } # hi', diff: '--- a\n+++ b\n@@ -1 +1 @@\n-x\n+y',
  gherkin: 'Feature: A\n  Scenario: B\n    Given "x"', glsl: 'uniform vec3 a;\nvoid main() { gl_FragColor = vec4(a, 1.0); }', hlsl: 'float4 main(float2 a : TEXCOORD0) : SV_Target { return 1; }', http: 'GET /a HTTP/1.1\nHost: b.c', mermaid: 'graph TD\n  A[Hi] --> B', verilog: 'module a(input b); assign c = b; endmodule // hi', 'system-verilog': 'module a(input logic b); always_ff @(posedge b) c <= 1; endmodule', vhdl: 'entity a is\n  port (b : in std_logic); -- hi\nend a;', viml: 'function! A()\n  echo "x"\nendfunction', wgsl: '@vertex fn a() -> vec4<f32> { return b; }',
};

const grammars = [...new Set(CODE_LANGUAGES.map((l) => l.grammar).filter(Boolean))];

test('the website loads the grammar of every language', () => {
  const loader = readFileSync(new URL('../../src/lib/codeHighlight.ts', import.meta.url), 'utf8');
  for (const g of grammars) assert.ok(loader.includes(`import('@shikijs/langs/${g}')`), g);
});

test('every language is really coloured', async () => {
  const code = await createHighlighterCore({ themes: [import('@shikijs/themes/github-dark-default')], langs: grammars.map((g) => import(`@shikijs/langs/${g}`)), engine: createOnigurumaEngine(import('shiki/wasm')) });
  const problems = grammars.filter((g) => {
    const lines = code.codeToTokensBase(SAMPLES[g] ?? '', { lang: g, theme: 'github-dark-default' });
    const colors = new Set(lines.flat().filter((t) => t.content.trim()).map((t) => t.color));
    return lines.map((line) => line.map((t) => t.content).join('')).join('\n') !== SAMPLES[g] || colors.size < 2;
  });
  assert.deepEqual(problems, []);
});

test('ids fit the database, are never used twice, and the ones in use stay', () => {
  for (const l of CODE_LANGUAGES) {
    assert.match(l.id, /^[a-z0-9+#-]{1,30}$/);
    assert.ok(CODE_GROUPS.some((g) => g.id === l.group), l.id);
  }
  assert.equal(new Set(CODE_LANGUAGES.map((l) => l.id)).size, CODE_LANGUAGES.length);
  assert.equal(new Set(CODE_LANGUAGES.map((l) => l.name)).size, CODE_LANGUAGES.length);
  for (const id of ['javascript', 'typescript', 'python', 'html', 'sql']) assert.ok(codeLanguage(id), id);
  assert.equal(codeLanguage('klingon'), undefined);
});

test('languages are found by name, short name and part of a name, best first', () => {
  const first = (q) => searchCodeLanguages(q)[0]?.name;
  for (const [q, name] of Object.entries({ js: 'JavaScript', TS: 'TypeScript', 'c++': 'C++', 'c#': 'C#', c: 'C', r: 'R', go: 'Go', golang: 'Go', py: 'Python', yml: 'YAML', k8s: 'Kubernetes YAML', postgres: 'PostgreSQL', ' objc ': 'Objective-C', proto: 'Protocol Buffers', plain: 'Plain text', rb: 'Ruby', 'f#': 'F#', script: 'Vim script' })) assert.equal(first(q), name, q);
  assert.ok(searchCodeLanguages('sql').length >= 6);
  assert.equal(searchCodeLanguages('').length, CODE_LANGUAGES.length);
  assert.deepEqual(searchCodeLanguages('zzzz'), []);
});
