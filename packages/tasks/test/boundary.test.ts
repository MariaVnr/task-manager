import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const srcDir = path.join(root, 'src');
const sources = fs.readdirSync(srcDir).filter((name) => name.endsWith('.ts'));

function importsOf(file: string): string[] {
  const code = fs.readFileSync(path.join(srcDir, file), 'utf8');
  const found = [...code.matchAll(/(?:from|require\()\s*['"]([^'"]+)['"]/g)];
  return found.map((match) => match[1] as string);
}

test('вихідні файли бібліотеки існують', () => {
  assert.ok(sources.length > 0);
});

test('бібліотека імпортує тільки власні файли поруч (./...)', () => {
  for (const file of sources) {
    for (const specifier of importsOf(file)) {
      assert.match(specifier, /^\.\/[\w-]+\.ts$/, `${file} імпортує "${specifier}"`);
    }
  }
});

test('бібліотека не звертається до бази, фреймворку чи контексту запиту', () => {
  const forbidden = /\b(pg|express|async_hooks|AsyncLocalStorage|process\.env|req\.|res\.)\b/;
  for (const file of sources) {
    const code = fs.readFileSync(path.join(srcDir, file), 'utf8');
    const withoutComments = code.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(withoutComments, forbidden, `${file} знає про деталі реалізації`);
  }
});

test('package.json бібліотеки не має залежностей часу виконання', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.peerDependencies, undefined);
});
