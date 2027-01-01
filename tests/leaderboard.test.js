const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const { join } = require("node:path");

const script = readFileSync(join(__dirname, "../leaderboard.js"), "utf8");
const firstPage = "https://api.github.com/search/repositories?q=topic:alchemyst-awesome-saas";
const secondPage = firstPage + "&page=2";

const repository = (owner, name, stars) => ({
  owner: { login: owner },
  full_name: owner + "/" + name,
  html_url: "https://github.com/" + owner + "/" + name,
  topics: ["alchemyst-awesome-saas"],
  stargazers_count: stars,
});

const page = (items, link = null) => new Response(JSON.stringify({ items }), {
  headers: link ? { Link: link } : {},
});

async function runLeaderboard(pages) {
  const requests = [];
  const output = [];
  const errors = [];
  const process = { exitCode: 0 };
  await runInNewContext(script, {
    process,
    console: {
      log: (line) => output.push(line),
      error: (...args) => errors.push(args.join(" ")),
    },
    fetch: async (url) => {
      requests.push(url);
      if (!pages.has(url)) throw new Error("Unexpected request: " + url);
      return pages.get(url);
    },
  });
  return { requests, markdown: output.join("\n"), errors, exitCode: process.exitCode };
}

test("ranks contributors using projects from every search page", async () => {
  const { requests, markdown } = await runLeaderboard(new Map([
    [firstPage, page(
      [repository("ada", "first", 4), repository("bea", "project", 7)],
      `<${secondPage}>; rel="next", <${secondPage}>; rel="last"`,
    )],
    [secondPage, page(
      [repository("ada", "second", 6), repository("cam", "project", 2)],
      `<${firstPage}>; rel="prev"`,
    )],
  ]));

  assert.deepEqual(requests, [firstPage, secondPage]);
  assert.match(markdown, /3\*\* contributors/);
  assert.match(markdown, /🥇 1 \| \[ada\].*ada\/first.*ada\/second.*\| 10 \|/);
});

test("keeps single-page results and excludes official repos", async () => {
  const { requests, markdown } = await runLeaderboard(new Map([
    [firstPage, page([repository("ada", "first", 4), repository("Alchemyst-ai", "example", 50)])],
  ]));

  assert.deepEqual(requests, [firstPage]);
  assert.match(markdown, /1\*\* contributors/);
  assert.doesNotMatch(markdown, /Alchemyst-ai/);
});

test("reports a failed search rather than printing an empty leaderboard", async () => {
  const { markdown, errors, exitCode } = await runLeaderboard(new Map([
    [firstPage, new Response('{"message":"API rate limit exceeded"}', { status: 403 })],
  ]));

  assert.equal(markdown, "");
  assert.match(errors.join("\n"), /403/);
  assert.equal(exitCode, 1);
});
