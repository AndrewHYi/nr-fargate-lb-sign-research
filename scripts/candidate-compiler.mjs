import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from '../candidates/node_modules/typescript/lib/typescript.js';

// Match the assignment's single-file ESM build. No candidate package, hooks,
// tsconfig, compiler plugins, or generated JavaScript run on this host.
export function compileCandidate(source) {
  const ast = ts.createSourceFile('index.ts', source, ts.ScriptTarget.ES2022, true);
  if (ast.checkJsDirective?.enabled === false) throw new Error('Candidate TypeScript checking must stay enabled');
  if (ast.referencedFiles.length || ast.typeReferenceDirectives.length || ast.libReferenceDirectives.length || ast.hasNoDefaultLib || ast.amdDependencies.length) {
    throw new Error('Use a self-contained src/index.ts without reference directives');
  }
  function checkImports(node) {
    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node) ||
        (ts.isExportDeclaration(node) && node.moduleSpecifier) || node.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require')) {
      throw new Error('Use a self-contained src/index.ts without imports');
    }
    ts.forEachChild(node, checkImports);
  }
  checkImports(ast);

  const directory = mkdtempSync(join(tmpdir(), 'parting-line-'));
  try {
    const path = join(directory, 'index.ts');
    writeFileSync(path, source);
    writeFileSync(join(directory, 'package.json'), '{"type":"module"}');
    const program = ts.createProgram([path], {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'], types: [], strict: true,
      noUncheckedIndexedAccess: true, noEmitOnError: true, newLine: ts.NewLineKind.LineFeed
    });
    let javascript;
    const result = program.emit(undefined, (filename, data) => { if (filename.endsWith('.js')) javascript = data; });
    if (result.emitSkipped || javascript === undefined) {
      const errors = result.diagnostics.slice(0, 5).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
      throw new Error('Candidate TypeScript compilation failed\n' + errors.join('\n'));
    }
    const emitted = ts.createSourceFile('index.js', javascript, ts.ScriptTarget.ES2022);
    const hasDefault = emitted.statements.some(statement => ts.isExportAssignment(statement) ||
      statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DefaultKeyword) ||
      (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause) &&
        statement.exportClause.elements.some(specifier => specifier.name.text === 'default')));
    if (!hasDefault) throw new Error('Expected a default export in the compiled src/index.ts');
    return javascript;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
