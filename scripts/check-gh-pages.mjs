#!/usr/bin/env node
/**
 * check-gh-pages — the GitHub Pages bundle validator.
 *
 * Runs INSIDE the gh-pages workflow (and locally via
 * `node scripts/check-gh-pages.mjs out`) right after the site export
 * (scripts/build-site-export.mjs) is assembled and BEFORE it is
 * uploaded: a broken site (a missing asset, a dead local link, an
 * http:// link that trips mixed-content on the https-only GitHub Pages
 * host) must fail the deploy loudly instead of shipping to the public
 * URL.
 */

// Import the required file system modules.
import {existsSync, readdirSync, readFileSync, statSync} from "node:fs";
// Import the path module for path resolution.
import path from "node:path";

// Define the site directory from arguments or default to "out".
const siteDir = process.argv[2] ?? "out";

// Define the base path from arguments or environment variables.
const baseArgIdx = process.argv.indexOf("--basePath");
const basePath = baseArgIdx !== -1 && process.argv[baseArgIdx + 1]
  ? process.argv[baseArgIdx + 1].replace(/\/+$/, "")
  : (process.env.REPO_NAME ? `/${process.env.REPO_NAME}` : "");

/** Recursively list every file under a directory. */
function WalkDirectory(directoryPath) {
  // Initialize the array to hold file paths.
  const fileList = [];
  // Iterate over all entries in the directory.
  for (const entry of readdirSync(directoryPath, {withFileTypes: true})) {
    // Construct the full path for the current entry.
    const fullPath = path.join(directoryPath, entry.name);
    // Check if the entry is a directory.
    if (entry.isDirectory()) {
      // Recursively walk the directory and add files to the list.
      fileList.push(...WalkDirectory(fullPath));
    } else {
      // Add the file path to the list.
      fileList.push(fullPath);
    }
  }
  // Return the complete list of files.
  return fileList;
}

/** Resolve a local reference against the bundle. */
function ResolvesInBundle(sourceFile, reference) {
  // Initialize the target path with the reference.
  let targetPath = reference;

  // Check if the target path is an absolute path.
  if (targetPath.startsWith("/")) {
    // Strip the base path if it matches the start of the target path.
    if (basePath && targetPath.startsWith(`${basePath}/`)) {
      targetPath = targetPath.slice(basePath.length);
    } else if (basePath && targetPath === basePath) {
      // Handle the case where the target path is exactly the base path.
      targetPath = "/";
    }

    // Resolve the path relative to the site directory.
    const resolvedPath = path.resolve(siteDir, `.${targetPath}`);
    // Check if the resolved path exists.
    if (existsSync(resolvedPath)) {
      return true;
    }

    // Attempt to match and strip the first directory segment as a fallback.
    // ONLY on base-path-less runs: the fallback exists for manual
    // invocations ("node scripts/check-gh-pages.mjs out") where the gate
    // cannot know the deployment prefix and a /<RepoName>/… reference
    // still deserves to resolve. WITH a base path known it is a masking
    // hazard — it would let /<anything>/… pass against the bundle — so it
    // stays off there; the root-absolute rule above already rejected
    // escapes, and legitimate references arrive base-path-prefixed.
    if (!basePath) {
      const segmentMatch = targetPath.match(/^\/[^/]+\/(.*)/);
      // Check if a segment match was found.
      if (segmentMatch) {
        // Resolve the fallback path without the first segment.
        const fallbackPath = path.resolve(siteDir, `./${segmentMatch[1]}`);
        // Check if the fallback path exists.
        if (existsSync(fallbackPath)) {
          return true;
        }
      }
    }

    // Determine the directory path for index.html resolution.
    const directoryPath = targetPath.endsWith("/") ? targetPath : `${targetPath}/`;
    // resolve the directory-style reference against the EXPORTED
    // site (siteDir): joining the WEB path directly tested the launcher's
    // CWD / the filesystem root instead of the bundle.
    return existsSync(path.join(siteDir, `.${directoryPath}`, "index.html"));
  }

  // Resolve relative paths based on the source file's directory.
  const relativeResolved = path.resolve(path.dirname(sourceFile), targetPath);
  // Check if the relative resolved path exists.
  if (existsSync(relativeResolved)) {
    return true;
  }

  // Check if an index.html exists for directory-style relative links.
  return existsSync(`${relativeResolved.replace(/\/+$/, "")}/index.html`);
}

// Initialize the array to store any identified problems.
const problemList = [];
// Initialize the array to store informational notes.
const noteList = [];

// Define the expected path for the main index.html file.
const indexPath = path.join(siteDir, "index.html");
// Check if the index.html file is missing or empty.
if (!existsSync(indexPath) || statSync(indexPath).size === 0) {
  // Log the failure and exit the process.
  console.error(`[gh-pages] FAIL: ${indexPath} is missing or empty.`);
  process.exit(1);
}

// Retrieve all HTML files within the site directory.
const htmlFiles = WalkDirectory(siteDir).filter((file) => file.endsWith(".html"));
// Initialize the counter for checked local references.
let localCheckedCount = 0;
// Initialize the counter for checked external references.
let externalCheckedCount = 0;

// Iterate over each HTML file to validate its references.
for (const htmlFile of htmlFiles) {
  // Read the content of the current HTML file.
  const fileContent = readFileSync(htmlFile, "utf8");
  // Extract all href and src attribute values using a regular expression.
  // SINGLE-QUOTED ATTRIBUTES TOO — the double-quote-only regex silently
  // skipped hand-edited href='…' links, so broken references shipped.
  const references = [...fileContent.matchAll(/(?:href|src)\s*=\s*(["'])([^"']+)\1/g)].map((match) => match[2]);

  // Iterate over each extracted reference.
  for (const ref of references) {
    // Skip anchor links and data URLs.
    if (ref.startsWith("#") || ref.startsWith("data:")) {
      continue;
    }

    // Remove query strings and hash fragments from the reference.
    const cleanRef = ref.split(/[?#]/)[0];
    // Skip if the cleaned reference is empty.
    if (!cleanRef) {
      continue;
    }

    // Check if the reference is an external HTTP or HTTPS URL.
    if (/^https?:\/\//i.test(cleanRef)) {
      // Increment the external reference counter.
      externalCheckedCount += 1;
      // Check if the external URL uses the insecure HTTP protocol.
      if (cleanRef.toLowerCase().startsWith("http://")) {
        // Add a problem regarding mixed content on GitHub Pages.
        problemList.push(`${path.relative(siteDir, htmlFile)}: http:// link "${ref}" — GitHub Pages is https-only (mixed content).`);
      }
      continue;
    }

    // Skip other protocol schemes like mailto or tel.
    if (/^[a-z][a-z0-9+.-]*:/i.test(cleanRef)) {
      continue;
    }

    // Increment the local reference counter.
    localCheckedCount += 1;

    // ROOT-ABSOLUTE ESCAPES (the footer coffee-QR 404 class): with
    // a deployment base path known, a root-absolute reference that does not
    // start with it resolves against the HOST ORIGIN — one level above the
    // deployed project root — no matter that the file sits in the bundle
    // (out/support/qr-code.png existed; hossambalaha.github.io/support/qr-code.png
    // still 404'd). Bundle existence alone can never prove reachability, so
    // with the base path known the gate fails the class outright instead of
    // resolving it against the bundle.
    if (basePath && cleanRef.startsWith("/") && cleanRef !== basePath && !cleanRef.startsWith(`${basePath}/`)) {
      problemList.push(`${path.relative(siteDir, htmlFile)}: root-absolute reference "${ref}" escapes the deployed base path ${basePath} — the browser resolves it against the host origin, outside the deployed root.`);
      continue;
    }

    // Validate if the local reference resolves within the bundle.
    if (!ResolvesInBundle(htmlFile, cleanRef)) {
      // Add a problem indicating the local reference is missing.
      problemList.push(`${path.relative(siteDir, htmlFile)}: local reference "${ref}" does not exist in the bundle.`);
    }
  }
}

// Check if the .nojekyll file exists to prevent Jekyll processing.
if (!existsSync(path.join(siteDir, ".nojekyll"))) {
  // Add a problem indicating the missing .nojekyll file.
  problemList.push(".nojekyll is missing — GitHub Pages runs the bundle through Jekyll, which silently deletes the _next/ asset directory.");
} else {
  // Add a note confirming the presence of the .nojekyll file.
  noteList.push(".nojekyll present");
}

// Check that the branded 404 page shipped — GitHub Pages serves 404.html
// for every unknown path; a missing file means visitors get the host's
// default unstyled error page instead of the app's own navigation back.
// (SEQUENTIAL, not nested inside the .nojekyll else — the old nesting
// skipped this gate exactly when the tree was already malformed.)
if (!existsSync(path.join(siteDir, "404.html")) || statSync(path.join(siteDir, "404.html")).size === 0) {
  // Add a problem indicating the missing 404 page.
  problemList.push("404.html is missing or empty — the exported bundle ships no branded not-found page (add src/app/not-found.tsx).");
} else {
  // Add a note confirming the presence of the 404 page.
  noteList.push("404.html present");
}

// Check if the _next directory exists for Next.js assets.
if (!existsSync(path.join(siteDir, "_next"))) {
  // Add a problem indicating the missing _next directory.
  problemList.push("The _next/ asset directory is missing — the export's JS/CSS chunks did not make it into the bundle.");
} else {
  // Add a note with the count of files in the _next directory.
  noteList.push(`_next/: ${WalkDirectory(path.join(siteDir, "_next")).length} file(s)`);
}

// Log the summary of the bundle validation.
console.log(`[gh-pages] bundle: ${htmlFiles.length} HTML file(s), ${localCheckedCount} local reference(s), ${externalCheckedCount} external link(s) checked.`);
// Log each informational note.
for (const note of noteList) {
  console.log(`[gh-pages] ${note}`);
}

// Check if any problems were identified during validation.
if (problemList.length > 0) {
  // Log the failure message with the total number of problems.
  console.error(`[gh-pages] FAIL: ${problemList.length} problem(s) — the page was NOT uploaded:`);
  // Log each identified problem.
  for (const problem of problemList) {
    console.error(`  - ${problem}`);
  }
  // Exit the process with a failure code.
  process.exit(1);
}

// Log the success message indicating the bundle is ready to ship.
console.log("[gh-pages] OK — the bundle may ship.");
