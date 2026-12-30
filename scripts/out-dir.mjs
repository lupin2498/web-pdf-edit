// Where a build may be written. The directory is emptied before the build
// writes into it, so the answer decides what can be lost. This file only
// looks: it never writes or deletes anything.
import fs from 'node:fs';
import path from 'node:path';

// (the root of the disk already ends with the separator)
const inside = (dir, parent) => dir === parent || dir.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
/** The directory behind links, as far as it exists. */
function real(dir) {
  try {
    return fs.realpathSync(dir);
  } catch {
    const parent = path.dirname(dir);
    return parent === dir ? dir : path.join(real(parent), path.basename(dir));
  }
}

/**
 * Why `outdir` may not be emptied and written, or null when it may.
 *
 *   root    the project directory
 *   outdir  the directory the build is to write
 *   free    the build is the free edition (scripts/export-static.mjs)
 *
 * 'dist'         the free edition where the server looks for its build
 * 'project'      the project directory, a directory in it, or one around it
 * 'file'         not a directory
 * 'checkout'     a git checkout
 * 'other-files'  a directory with files that are not an earlier build
 */
export function outDirProblem({ root, outdir, free = false }) {
  const project = real(path.resolve(root));
  const target = real(path.resolve(outdir));
  // dist/ is the build the server serves: the only place inside the project,
  // and never an editor that counts no pages.
  if (target === path.join(project, 'dist')) return free ? 'dist' : null;
  if (inside(target, project) || inside(project, target)) return 'project';
  if (!fs.existsSync(target)) return null;
  if (!fs.statSync(target).isDirectory()) return 'file';
  if (fs.existsSync(path.join(target, '.git'))) return 'checkout';
  const earlierBuild = fs.existsSync(path.join(target, 'app', 'sw.js')) && fs.existsSync(path.join(target, 'assets'));
  if (fs.readdirSync(target).length && !earlierBuild) return 'other-files';
  return null;
}
