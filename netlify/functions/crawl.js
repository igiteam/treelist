exports.handler = async (event) => {
  const headers = { "Content-Type": "application/json" };

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers, body: JSON.stringify({ error: "POST required" }) };
  }

  try {
    const { url, maxDepth = 4, maxPages = 150 } = JSON.parse(event.body || "{}");
    const rootUrl = new URL(url);

    if (!["http:", "https:"].includes(rootUrl.protocol)) {
      throw new Error("Only HTTP and HTTPS URLs are supported.");
    }

    const basePath = rootUrl.origin + rootUrl.pathname; // e.g. https://jkdf2.net/JKBot/JKArchive/
    const rootDir = rootUrl.searchParams.get("dir") || "";
    const visited = new Set();
    let pagesFetched = 0;

    function decodeHtml(str) {
      return str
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
      const anchorRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let match;

      while ((match = anchorRegex.exec(html)) !== null) {
        const rawHref = decodeHtml(match[1]);
        const rawText = decodeHtml(match[2].replace(/<[^>]+>/g, ""));

        if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:")) continue;
        // Skip parent directory ("..") and sorting query links (?sort=...)
        if (rawText === ".." || rawText === "Parent Directory") continue;

        let resolved;
        try {
          resolved = new URL(rawHref, currentUrl);
        } catch {
          continue;
        }

        // Stay on the same host
        if (resolved.origin !== rootUrl.origin) continue;

        const dirParam = resolved.searchParams.get("dir");

        // Subdirectory link in Directory Lister (?dir=...)
        if (
          resolved.pathname === rootUrl.pathname &&
          dirParam &&
          dirParam !== currentUrl.searchParams.get("dir")
        ) {
          // Only go deeper into children of the starting directory
          if (!rootDir || dirParam.startsWith(rootDir + "/") || dirParam === rootDir) {
            const name = dirParam.split("/").pop() || rawText;
            dirs.push({ name, url: resolved.href, dir: dirParam });
          }
          continue;
        }

        // Skip sorting/UI links on the directory lister itself
        if (resolved.pathname === rootUrl.pathname && !dirParam) continue;

        // Direct file link (anything inside the archive path that isn't a ?dir= query)
        if (resolved.pathname.startsWith(rootUrl.pathname) && resolved.pathname !== rootUrl.pathname) {
          const name = decodeURIComponent(resolved.pathname.split("/").pop() || rawText);
          if (name && name !== ".tmb") {
            files.push({ name, url: resolved.href });
          }
        }
      }

      // Deduplicate by URL
      const uniqueDirs = Array.from(new Map(dirs.map(d => [d.url, d])).values());
      const uniqueFiles = Array.from(new Map(files.map(f => [f.url, f])).values());
      return { dirs: uniqueDirs, files: uniqueFiles };
    }

    async function crawlNode(targetUrl, name, depth) {
      const node = {
        name,
        url: targetUrl,
        dirs: [],
        files: [],
        truncated: false,
        error: null
      };

      if (visited.has(targetUrl)) return node;
      visited.add(targetUrl);

      if (pagesFetched >= maxPages) {
        node.truncated = true;
        return node;
      }

      pagesFetched++;

      try {
        const res = await fetch(targetUrl, {
          headers: { "User-Agent": "JKDF2-Archive-Crawler/1.0" }
        });
        if (!res.ok) {
          node.error = `HTTP ${res.status}`;
          return node;
        }
        const html = await res.text();
        const parsed = parseListing(html, new URL(targetUrl));
        node.files = parsed.files;

        if (depth < maxDepth) {
          // Crawl subdirectories in small batches of 6 for speed
          const batchSize = 6;
          for (let i = 0; i < parsed.dirs.length; i += batchSize) {
            const batch = parsed.dirs.slice(i, i + batchSize);
            const children = await Promise.all(
              batch.map(d => crawlNode(d.url, d.name, depth + 1))
            );
            node.dirs.push(...children);
          }
        } else if (parsed.dirs.length > 0) {
          node.truncated = true;
          node.dirs = parsed.dirs.map(d => ({
            name: d.name,
            url: d.url,
            dirs: [],
            files: [],
            truncated: true,
            error: null
          }));
        }
      } catch (err) {
        node.error = err.message;
      }

      return node;
    }

    const rootName = rootDir ? rootDir.split("/").pop() : rootUrl.hostname;
    const tree = await crawlNode(rootUrl.href, rootName, 0);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ tree, pagesFetched })
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: error.message })
    };
  }
};
