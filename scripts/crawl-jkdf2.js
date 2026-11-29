import fs from "node:fs/promises";

const START_URL = process.env.START_URL || "https://jkdf2.net/JKBot/JKArchive/?dir=JKDF2%2FJKDF2";
const MAX_DEPTH = Number(process.env.MAX_DEPTH || 6);
const visited = new Set();

function decodeHtml(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .trim();
}

function parseListing(html, currentUrl) {
  const dirs = [];
  const files = [];
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;

  while ((m = re.exec(html)) !== null) {
    const href = decodeHtml(m[1]);
    const text = decodeHtml(m[2].replace(/<[^>]+>/g, ""));
    if (!href || href.startsWith("#") || href.startsWith("mailto:")) continue;
    if (text === ".." || text === "Parent Directory") continue;

    let resolved;
    try {
      resolved = new URL(href, currentUrl);
    } catch {
      continue;
    }
    if (resolved.origin !== currentUrl.origin) continue;

    const dirParam = resolved.searchParams.get("dir");
    if (resolved.pathname === currentUrl.pathname && dirParam && dirParam !== currentUrl.searchParams.get("dir")) {
      dirs.push({ name: dirParam.split("/").pop() || text, url: resolved.href });
      continue;
    }
    if (resolved.pathname === currentUrl.pathname && !dirParam) continue;

    if (resolved.pathname.startsWith(currentUrl.pathname) && resolved.pathname !== currentUrl.pathname) {
      const name = decodeURIComponent(resolved.pathname.split("/").pop() || text);
      if (name && name !== ".tmb") files.push({ name, url: resolved.href });
    }
  }

  return {
    dirs: Array.from(new Map(dirs.map(d => [d.url, d])).values()),
    files: Array.from(new Map(files.map(f => [f.url, f])).values())
  };
}

async function crawl(url, name, depth = 0) {
  const node = { name, url, dirs: [], files: [] };
  if (visited.has(url) || depth > MAX_DEPTH) return node;
  visited.add(url);

  const res = await fetch(url, {
    headers: { "User-Agent": "JKDF2-Archive-Indexer/1.0" }
  });
  if (!res.ok) return node;
  const parsed = parseListing(await res.text(), new URL(url));
  node.files = parsed.files;

  for (const d of parsed.dirs) {
    node.dirs.push(await crawl(d.url, d.name, depth + 1));
  }
  return node;
}

function collectUrls(node, out = []) {
  for (const f of node.files) out.push(f.url);
  for (const d of node.dirs) collectUrls(d, out);
  return out;
}

const tree = await crawl(new URL(START_URL).href, "JKDF2");
const urls = collectUrls(tree);

await fs.writeFile("archive.json", JSON.stringify(tree, null, 2));
await fs.writeFile("urls.txt", urls.join("\n") + "\n");
console.log(`Done: ${visited.size} folders, ${urls.length} files.`);
