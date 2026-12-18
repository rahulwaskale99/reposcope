<p align="center"><a href="https://github.com/rahulwaskale99"><img src="https://raw.githubusercontent.com/rahulwaskale99/rahulwaskale99/main/gallery/signature.svg" width="145" alt="waskel_ji"></a><br><sub>reposcope &nbsp; · &nbsp; <a href="https://rahulwaskale99.github.io/stressframe/?guide=reposcope">Quick start &amp; optional AI help</a></sub></p>

# RepoScope

**Paste a GitHub pull request. See which files depend on the change, then follow the import chain to a test.**

[**Open RepoScope**](https://rahulwaskale99.github.io/reposcope/) · [**Try a real Express PR**](https://rahulwaskale99.github.io/reposcope/?demo=pr) · [Watch the 10-second demo](https://rahulwaskale99.github.io/reposcope/images/demo.gif) · [Run locally](#run-locally)

[![RepoScope rotating the Axios code map, highlighting downstream files and tracing a test back to lib/utils.js](https://rahulwaskale99.github.io/reposcope/images/demo.gif)](https://rahulwaskale99.github.io/reposcope/)

Built by [waskel_ji](https://github.com/rahulwaskale99). No sign-in, API key, package install or server required for local analysis.

## Try a review in 30 seconds

1. [Open the example for Express PR #7595](https://rahulwaskale99.github.io/reposcope/?demo=pr). Its three changed paths are already selected.
2. Choose **Tests** and select `test/acceptance/web-service.js`. The map isolates a five-file path from the test to `lib/request.js`.
3. Choose **Copy report** for a Markdown checklist, or **Export → Interactive map** to send a teammate a self-contained HTML file.

[![Numbered import chain from an Express acceptance test to a changed source file](https://rahulwaskale99.github.io/reposcope/images/review-chain.jpg)](https://rahulwaskale99.github.io/reposcope/images/review-chain.jpg)

The map follows static imports. A highlighted test is a candidate for review. RepoScope does not run tests or predict failures.

## Bring your own code

| Starting point | What to do |
| --- | --- |
| Public GitHub repository | Choose **Open repo**. Paste `owner/repo`, a repository URL or a branch URL. |
| Public GitHub pull request | Paste the PR URL. RepoScope maps existing dependencies at the base commit, before the proposed change. |
| Private project | Choose **Local folder** or drop a ZIP. The files are processed in the browser. |
| Git diff | Load the corresponding project first, then drop a patch or paste a unified diff with **Load diff**. |
| One file | Press **/** to search. Choose **Trace impact**, then click more buildings to combine changes. |

## Read the city

Every building is a source file. Color groups folders. Switch **Height** between line count and the number of direct importers. Drag to orbit, Shift-drag to pan, scroll or pinch to zoom, and press **R** to reset.

In impact mode, orange marks changes, coral shows downstream files, and purple highlights potential tests. Selecting a row isolates one shortest import path. The numbers follow the direction of the imports, from the consumer back to a changed file.

| [Axios code map](https://rahulwaskale99.github.io/reposcope/images/map-overview.jpg) | [Express PR impact](https://rahulwaskale99.github.io/reposcope/images/pr-overview.jpg) |
| --- | --- |
| [![Axios source and test folders](https://rahulwaskale99.github.io/reposcope/images/map-overview.jpg)](https://rahulwaskale99.github.io/reposcope/images/map-overview.jpg) | [![Three changed files in Express](https://rahulwaskale99.github.io/reposcope/images/pr-overview.jpg)](https://rahulwaskale99.github.io/reposcope/images/pr-overview.jpg) |

## Run locally

Open `index.html` directly in a recent browser. It includes the renderer, analyzer, and examples. The command-line tool uses Node.js 20 or newer and Git for revision comparisons.

```sh
git clone https://github.com/rahulwaskale99/reposcope.git
cd reposcope

# Generate an interactive HTML file for another checkout
node cli.cjs ../my-project --out city.html

# Review tracked changes relative to a local Git revision
node cli.cjs ../my-project --diff HEAD --out review.html --report review.md

# Trace a path without a Git repository
node cli.cjs ../my-project --file src/utils.js --out utils.html --report -
```

Use `--file` multiple times to combine changes or `--patch changes.diff` to read a patch file. The CLI scans the current working tree. Set distinct output paths or pass `--force` to replace an existing output.

## What the analyzer can see

- **JavaScript and TypeScript** — relative imports, re-exports, literal dynamic imports, CommonJS, directory indexes, simple workspace package names and common `src` aliases. Vue and Svelte use the same import scanner.
- **Python** — module imports, relative imports, and common `src` layouts.
- **Java and Kotlin** — explicit package imports and simple wildcard matching.
- The resolver uses syntax heuristics. Runtime loading, implicit references, custom build rules, ambiguous names, and unsupported languages can leave gaps. Paths that look like tests can include helpers and fixtures.
- GitHub scans use the public GitHub API and fetch public file text from jsDelivr or GitHub. Network failures and rate limits can produce partial results. Only public repositories are supported by URL.
- Browser limits are 450 source files for GitHub, 2,500 locally, 512 KiB per source file, 42 MiB total source text and 80 MiB per ZIP. PR imports support up to 1,000 changed paths. The CLI allows up to 10,000 inputs and 128 MiB of source text. Common generated and vendor directories are skipped.
- PR maps use old paths for renames. Files added in the PR are absent from the base. The CLI and pasted diffs use the loaded snapshot. Unmatched paths are listed separately when a matching path exists.
- Local imports do not upload files. Exported maps and reports contain project and file names, counts, dependencies and selected paths. Review these details before sharing. Only open interactive HTML from sources you trust.

## Development

```sh
node build.cjs
node --test
```

Edit the files in [src](src) and rebuild the standalone `index.html`. The browser and CLI share [the analyzer](src/core.js). A reverse breadth-first traversal records one shortest chain for each reachable file, even when the project has circular imports. The canvas samples edges in dense views. Reports use the full resolved graph.

The bundled [sample data](src/examples.json) contains paths, line counts and resolved import indexes derived from [Axios v1.7.9](https://github.com/axios/axios/tree/v1.7.9), [Express 4.21.2](https://github.com/expressjs/express/tree/4.21.2), [Flask 3.1.0](https://github.com/pallets/flask/tree/3.1.0), and the [base commit](https://github.com/expressjs/express/tree/43fca52d28a422c8be48fd489cbd4f2d6152bab6) of [Express PR #7595](https://github.com/expressjs/express/pull/7595). The snapshots contain no source text from those projects.
