const markdownIt = require("markdown-it");

function slugifyValue(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function countWords(text) {
  const cleaned = String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_>`~\-\[\]()]/g, " ")
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

module.exports = function (eleventyConfig) {
  eleventyConfig.setServerOptions({ showAllHosts: true });

  /* //////////////////////////////////////////////////
  PASS THROUGH UNCHANGED
  */ //////////////////////////////////////////////////
  eleventyConfig.addPassthroughCopy("src/css");
  eleventyConfig.addPassthroughCopy("assets");
  eleventyConfig.addPassthroughCopy("src/images");

  /* //////////////////////////////////////////////////
  MARKDOWN PARSER (safe for user-submitted markdown)
  */ //////////////////////////////////////////////////
  const md = markdownIt({
    html: false,
    linkify: false,
    typographer: true,
  });
  eleventyConfig.setLibrary("md", md);

  /* //////////////////////////////////////////////////
  FILTERS
  */ //////////////////////////////////////////////////
  eleventyConfig.addFilter("formatDate", (date) => {
    if (!date) return "";
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return "";
    const day = d.getDate();
    const suffix =
      day % 10 === 1 && day !== 11 ? "st" :
      day % 10 === 2 && day !== 12 ? "nd" :
      day % 10 === 3 && day !== 13 ? "rd" :
      "th";
    const month = d.toLocaleString("en-GB", { month: "long" });
    return `${day}${suffix} ${month}, ${d.getFullYear()}`;
  });

  eleventyConfig.addFilter("slugifyValue", slugifyValue);

  eleventyConfig.addFilter("findAuthorById", (authors, id) => {
    if (!Array.isArray(authors)) return null;
    return authors.find((author) => author.id === id) || null;
  });

  eleventyConfig.addFilter("jsonify", (value) => {
    return JSON.stringify(value);
  });

  eleventyConfig.addFilter("wordCount", (story) => {
    if (story && story.data && Number(story.data.wordCount) > 0) {
      return Number(story.data.wordCount);
    }
    return countWords(story && story.templateContent ? story.templateContent : "");
  });

  /* //////////////////////////////////////////////////
  COLLECTIONS
  */ //////////////////////////////////////////////////
  const isLiveStory = (story) => !(story && story.data && story.data.delisted === true);

  eleventyConfig.addCollection("stories", (collectionApi) => {
    return collectionApi
      .getFilteredByGlob("src/stories/*.md")
      .filter(isLiveStory)
      .sort((a, b) => b.date - a.date);
  });

  eleventyConfig.addCollection("authors", async (collectionApi) => {
    const bios = collectionApi.getFilteredByGlob("src/AuthorBios/*.md");
    const stories = collectionApi.getFilteredByGlob("src/stories/*.md").filter(isLiveStory);

    const authors = [];
    for (const bio of bios) {
      const template = await bio.template.read();
      const renderedBio = md.render(template.content || "");
      authors.push({
        id: bio.data.authorId,
        name: bio.data.authorName,
        website: bio.data.website || "",
        bioHtml: renderedBio,
        bioText: (template.content || "").trim(),
        stories: stories.filter(
          (story) => story.data.authorId === bio.data.authorId
        ),
      });
    }

    return authors;
  });

  // Unique constellations for static deep-link pages (SEO + OpenGraph)
  eleventyConfig.addCollection("genreConstellations", (collectionApi) => {
    const stories = collectionApi.getFilteredByGlob("src/stories/*.md").filter(isLiveStory);
    const map = new Map();
    for (const story of stories) {
      const genres = Array.isArray(story.data.genres) ? story.data.genres : [];
      for (const genre of genres) {
        const slug = slugifyValue(genre);
        if (!slug) continue;
        if (!map.has(slug)) {
          map.set(slug, { type: "genre", name: genre, slug, count: 0 });
        }
        map.get(slug).count += 1;
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  });

  eleventyConfig.addCollection("venueConstellations", (collectionApi) => {
    const stories = collectionApi.getFilteredByGlob("src/stories/*.md").filter(isLiveStory);
    const map = new Map();
    for (const story of stories) {
      const venues = Array.isArray(story.data.rejectedBy) ? story.data.rejectedBy : [];
      for (const venue of venues) {
        const slug = slugifyValue(venue);
        if (!slug) continue;
        if (!map.has(slug)) {
          map.set(slug, { type: "rejected-by", name: venue, slug, count: 0 });
        }
        map.get(slug).count += 1;
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  });

  return {
    dir: {
      input: "src",
      includes: "_includes",
      data: "_data",
      output: "_site",
    },
    templateFormats: ["njk", "md", "html"],
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
  };
};
