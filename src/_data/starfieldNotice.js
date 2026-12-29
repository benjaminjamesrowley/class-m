const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const MarkdownIt = require("markdown-it");

const NOTICE_PATH = path.resolve(__dirname, "../../starfield-notice.md");

const md = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: true,
});

function parseStarfieldNoticeMarkdown(rawContent) {
  const cleaned = String(rawContent || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();

  if (!cleaned) {
    return { enabled: false, hash: "", html: "" };
  }

  const hash = crypto.createHash("sha256").update(cleaned).digest("hex").slice(0, 12);
  const html = md.render(cleaned).trim();

  return {
    enabled: Boolean(html),
    hash,
    html,
  };
}

function loadStarfieldNoticeFromFile(filePath = NOTICE_PATH) {
  if (!fs.existsSync(filePath)) {
    return { enabled: false, hash: "", html: "" };
  }
  const raw = fs.readFileSync(filePath, "utf8");
  return parseStarfieldNoticeMarkdown(raw);
}

module.exports = function () {
  return loadStarfieldNoticeFromFile(NOTICE_PATH);
};
module.exports.parseStarfieldNoticeMarkdown = parseStarfieldNoticeMarkdown;
module.exports.loadStarfieldNoticeFromFile = loadStarfieldNoticeFromFile;
