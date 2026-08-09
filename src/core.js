import { createHash } from 'node:crypto';
import { lstat, mkdir, open, readdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';

const EXTENSIONS = {
  Documents: new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.csv', '.md']),
  Images: new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.heic']),
  Installers: new Set(['.exe', '.msi', '.dmg', '.pkg', '.deb', '.rpm', '.zip', '.7z', '.rar']),
};

export function classifyFile(name) {
  if (/^(screen\s?shot|screenshot|스크린샷)[ _-]/i.test(name)) return 'Screenshots';
  const extension = path.extname(name).toLowerCase();
  for (const [category, extensions] of Object.entries(EXTENSIONS)) {
    if (extensions.has(extension)) return category;
  }
  return 'Others';
}

function datePart(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function standardizeName(name, modifiedAt, hash) {
  const extension = path.extname(name).toLowerCase();
  const stem = path.basename(name, path.extname(name))
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'file';
  return `${datePart(modifiedAt)}_${stem}_${hash.slice(0, 8)}${extension}`;
}

async function hashFile(filePath) {
  const hash = createHash('sha256');
  const file = await open(filePath, 'r');
  try {
    for await (const chunk of file.createReadStream()) hash.update(chunk);
  } finally {
    await file.close();
  }
  return hash.digest('hex');
}

export async function scanDirectory(root) {
  const rootStat = await stat(root);
  if (!rootStat.isDirectory()) throw new Error('Selected path is not a directory.');
  const entries = (await readdir(root, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  const files = [];
  const seenHashes = new Set();

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const filePath = path.join(root, entry.name);
    const info = await lstat(filePath);
    if (!info.isFile() || info.isSymbolicLink()) continue;
    const hash = await hashFile(filePath);
    files.push({
      name: entry.name,
      path: filePath,
      size: info.size,
      modifiedAt: info.mtime.toISOString(),
      hash,
      duplicate: seenHashes.has(hash),
      category: classifyFile(entry.name),
    });
    seenHashes.add(hash);
  }
  return files;
}

function isInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function categoryEnabled(category, settings) {
  const keys = { Documents: 'documents', Images: 'images', Installers: 'installers', Screenshots: 'screenshots', Others: 'others' };
  return settings[keys[category]] !== false;
}

export function buildPlan(root, files, settings = {}) {
  return files
    .filter((file) => categoryEnabled(file.category, settings))
    .map((file) => {
      const category = settings.duplicates && file.duplicate ? 'Duplicates' : file.category;
      const targetName = settings.rename
        ? standardizeName(file.name, new Date(file.modifiedAt), file.hash)
        : file.name;
      return {
        source: file.path,
        destination: path.join(root, category, targetName),
        category,
        name: file.name,
        targetName,
        size: file.size,
        duplicate: file.duplicate,
      };
    });
}

export async function executePlan(root, plan) {
  const resolvedRoot = path.resolve(root);
  const completed = [];
  for (const item of plan) {
    if (!isInside(resolvedRoot, item.source) || !isInside(resolvedRoot, item.destination)) {
      throw new Error('Refusing to move a file outside the selected root.');
    }
    const sourceInfo = await lstat(item.source);
    if (!sourceInfo.isFile() || sourceInfo.isSymbolicLink()) throw new Error('Only regular files can be moved.');
    await mkdir(path.dirname(item.destination), { recursive: true });
    try {
      await rename(item.source, item.destination);
      completed.push({ source: item.source, destination: item.destination });
    } catch (error) {
      for (const moved of completed.reverse()) await rename(moved.destination, moved.source).catch(() => {});
      throw error;
    }
  }
  return { root: resolvedRoot, createdAt: new Date().toISOString(), moves: completed };
}

export async function undoPlan(root, manifest) {
  const resolvedRoot = path.resolve(root);
  if (path.resolve(manifest.root) !== resolvedRoot) throw new Error('Manifest root does not match selected root.');
  for (const item of [...manifest.moves].reverse()) {
    if (!isInside(resolvedRoot, item.source) || !isInside(resolvedRoot, item.destination)) {
      throw new Error('Refusing to restore a file outside the selected root.');
    }
    await rename(item.destination, item.source);
  }
}
