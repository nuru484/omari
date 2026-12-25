// `expo start` writes a .gitignore here that a build server never sees: left
// in, a build and the updates made for it would not match.
// The scripts in package.json change nothing native either.
module.exports = { sourceSkips: ["GitIgnore", "PackageJsonScriptsAll"] };
