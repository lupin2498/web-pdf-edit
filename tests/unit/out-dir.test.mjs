// Where a build may be written (scripts/out-dir.mjs). The build empties its
// directory first, so this decides what can be lost. The function only
// looks at the disk: these tests never run a build.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { outDirProblem } from '../../scripts/out-dir.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let work;
before(() => {
  work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pdfedit-outdir-')));
});
after(() => {
  fs.rmSync(work, { recursive: true, force: true });
});
const dir = (name, files = {}) => {
  const d = path.join(work, name);
  fs.mkdirSync(d, { recursive: true });
  for (const [f, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
    fs.writeFileSync(path.join(d, f), content);
  }
  return d;
};

test('dist is for the build of the server only: never the free edition', () => {
  assert.equal(outDirProblem({ root: ROOT, outdir: path.join(ROOT, 'dist') }), null);
  assert.equal(outDirProblem({ root: ROOT, outdir: path.join(ROOT, 'dist'), free: true }), 'dist');
});

test('nothing else in the project, the project itself or a directory around it', () => {
  for (const free of [false, true]) {
    for (const outdir of [ROOT, path.join(ROOT, 'src'), path.join(ROOT, 'tests', 'output', 'site'), path.join(ROOT, 'dist', 'free'), path.join(ROOT, 'new-directory'), path.join(ROOT, '.git'), path.dirname(ROOT), path.parse(ROOT).root]) {
      assert.equal(outDirProblem({ root: ROOT, outdir, free }), 'project', `${outdir} (free: ${free})`);
    }
  }
  // A link to the project is the project.
  const link = path.join(work, 'link-to-project');
  fs.symlinkSync(ROOT, link, 'dir');
  assert.equal(outDirProblem({ root: ROOT, outdir: link, free: true }), 'project');
  assert.equal(outDirProblem({ root: ROOT, outdir: path.join(link, 'dist'), free: true }), 'dist');
  assert.equal(outDirProblem({ root: ROOT, outdir: path.join(link, 'site'), free: true }), 'project');
});

test('outside the project: a new or an empty directory, or an earlier build', () => {
  assert.equal(outDirProblem({ root: ROOT, outdir: path.join(work, 'not-there-yet', 'site'), free: true }), null);
  assert.equal(outDirProblem({ root: ROOT, outdir: dir('empty'), free: true }), null);
  assert.equal(outDirProblem({ root: ROOT, outdir: dir('earlier', { 'app/sw.js': '', 'assets/app.js': '', 'index.html': '' }), free: true }), null);
});

test('outside the project: never a directory with other files, a git checkout or a file', () => {
  assert.equal(outDirProblem({ root: ROOT, outdir: dir('documents', { 'thesis.docx': 'years of work' }), free: true }), 'other-files');
  assert.equal(outDirProblem({ root: ROOT, outdir: dir('half', { 'app/sw.js': '' }), free: true }), 'other-files', 'app/sw.js alone is no earlier build');
  assert.equal(outDirProblem({ root: ROOT, outdir: dir('checkout', { '.git/HEAD': 'ref: refs/heads/main' }), free: true }), 'checkout');
  // A checkout that holds an earlier export is still a checkout: its history would go with it.
  assert.equal(outDirProblem({ root: ROOT, outdir: dir('pages-repo', { '.git/HEAD': 'x', 'app/sw.js': '', 'assets/app.js': '' }), free: true }), 'checkout');
  assert.equal(outDirProblem({ root: ROOT, outdir: path.join(dir('files', { 'a-file': 'x' }), 'a-file'), free: true }), 'file');
  assert.equal(fs.readFileSync(path.join(work, 'documents', 'thesis.docx'), 'utf8'), 'years of work');
});
