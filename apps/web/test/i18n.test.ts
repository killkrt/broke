import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import en from "../src/i18n/en.json" with { type: "json" };
import it_ from "../src/i18n/it.json" with { type: "json" };

/**
 * Guardrail 5: every user-facing string goes through the i18n catalogue. This test reads every
 * component and fails on JSX text or user-facing attributes written as literals, and on t() keys
 * missing from the catalogue.
 */
const SRC = path.resolve(import.meta.dirname, "..", "src");
const USER_FACING_ATTRIBUTES = new Set(["aria-label", "title", "placeholder", "alt", "label"]);
/** Text without letters (symbols, units, separators) is not language. */
const hasWords = (s: string) => /\p{L}{2,}/u.test(s);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.tsx?$/.test(name) && !name.endsWith(".d.ts") && name !== "schema.ts" ? [full] : [];
  });
}

function keyExists(key: string, plural: boolean): boolean {
  const lookup = (k: string) =>
    k
      .split(".")
      .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], it_);
  if (typeof lookup(key) === "string") return true;
  return (
    plural && typeof lookup(`${key}_other`) === "string" && typeof lookup(`${key}_one`) === "string"
  );
}

interface Finding {
  file: string;
  line: number;
  text: string;
}

function scan(file: string) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const literals: Finding[] = [];
  const keys: (Finding & { plural: boolean })[] = [];
  const at = (n: ts.Node) => source.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const rel = path.relative(SRC, file);

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && hasWords(node.text)) {
      literals.push({ file: rel, line: at(node), text: node.text.trim() });
    }
    if (
      ts.isJsxAttribute(node) &&
      USER_FACING_ATTRIBUTES.has(node.name.getText(source)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer) &&
      hasWords(node.initializer.text)
    ) {
      literals.push({ file: rel, line: at(node), text: node.initializer.text });
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "t" &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const options = node.arguments[1];
      const plural =
        options !== undefined &&
        ts.isObjectLiteralExpression(options) &&
        options.properties.some((p) => p.name?.getText(source) === "count");
      keys.push({ file: rel, line: at(node), text: node.arguments[0].text, plural });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { literals, keys };
}

describe("i18n", () => {
  const results = files(SRC).map(scan);

  it("components contain no user-facing text outside the catalogue", () => {
    expect(results.flatMap((r) => r.literals)).toEqual([]);
  });

  it("every static key used with t() exists in it.json", () => {
    const missing = results.flatMap((r) => r.keys).filter((k) => !keyExists(k.text, k.plural));
    expect(missing).toEqual([]);
  });

  it("en.json has the same keys and placeholders as it.json (D34)", () => {
    const flat = (node: object, prefix = ""): [string, string][] =>
      Object.entries(node).flatMap(([k, v]) =>
        typeof v === "object" && v !== null
          ? flat(v, `${prefix}${k}.`)
          : [[`${prefix}${k}`, String(v)]],
      );
    const holes = (text: string) => [...text.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]).sort();
    const english = new Map(flat(en));
    const italian = flat(it_);
    expect(italian.map(([k]) => k)).toEqual([...english.keys()]);
    const wrong = italian.filter(
      ([k, v]) =>
        JSON.stringify(holes(v)) !== JSON.stringify(holes(english.get(k) ?? "")) ||
        english.get(k) === "",
    );
    expect(wrong).toEqual([]);
  });

  it("the scan finds what it should (self-check)", () => {
    const probe = path.join(import.meta.dirname, "fixtures", "untranslated.tsx");
    const { literals, keys } = scan(probe);
    expect(literals.map((l) => l.text)).toEqual(["Ciao mondo", "Chiudi"]);
    expect(keys.map((k) => k.text)).toEqual(["does.not.exist"]);
  });
});
