module.exports = function (eleventyConfig) {
  eleventyConfig.setServerOptions({ showAllHosts: true });
  eleventyConfig.addWatchTarget("./starfield-notice.md");

  /* //////////////////////////////////////////////////
  PASS THROUGH UNCHANGED
  */ //////////////////////////////////////////////////
  eleventyConfig.addPassthroughCopy("src/css");
  eleventyConfig.addPassthroughCopy("assets");
  eleventyConfig.addPassthroughCopy("src/images");

  /* //////////////////////////////////////////////////
  FILTERS
  */ //////////////////////////////////////////////////
  eleventyConfig.addFilter("jsonify", (value) => {
    return JSON.stringify(value);
  });

  return {
    dir: {
      input: "src",
      includes: "_includes",
      data: "_data",
      output: "_site",
    },
    templateFormats: ["njk", "html"],
    htmlTemplateEngine: "njk",
  };
};
