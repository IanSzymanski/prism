// electron-builder's afterPack hook: checks the plugin copied into the packed app (resources/plugin/prism) before any
// installer is made from it, with tools/check-plugin.js: LF line endings in every text file and every brand's pinned
// SHA-256. A Windows checkout with core.autocrlf=true once shipped it CRLF and the brands refused to build.
const path = require("path");
const { check } = require("../../tools/check-plugin.js");

exports.default = async function afterPack(context) {
  const { appOutDir, electronPlatformName, packager } = context;
  const resources = electronPlatformName === "darwin" || electronPlatformName === "mas"
    ? path.join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents", "Resources")
    : path.join(appOutDir, "resources");
  const plugin = path.join(resources, "plugin", "prism"), r = check(plugin);
  if (r.errors.length) throw new Error(`the packed plugin (${plugin}) is not what ships:\n${r.errors.join("\n")}`);
  console.log(`  • check-plugin: ${r.text} text files have LF line endings; ${r.pins} pinned files match (${r.brands.join(", ")})`);
};
