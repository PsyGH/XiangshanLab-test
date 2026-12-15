const BASE = 'https://api.github.com';
const UPSTREAM = '/repos/riscv/riscv-arch-test';

function headers(token) {
  const result = {
    accept: 'application/vnd.github+json',
    'user-agent': 'XiangShanLab-ACT4-Workflow',
    'x-github-api-version': '2022-11-28'
  };
  if (token) result.authorization = `Bearer ${token}`;
  return result;
}

async function fetchJson(path, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch is not available');
  }
  const token = options.token ?? process.env.ACT4_UPSTREAM_TOKEN;
  const response = await fetchImpl(`${BASE}${path}`, {headers: headers(token)});
  const remaining = response.headers?.get?.('x-ratelimit-remaining');
  if (response.status === 403 || response.status === 429) {
    if (remaining === '0' || response.status === 429) {
      const error = new Error('GitHub API rate limit exceeded');
      error.code = 'RATE_LIMIT';
      throw error;
    }
  }
  if (response.status === 404) {
    const error = new Error(`GitHub API 404: ${path}`);
    error.code = 'NOT_FOUND';
    throw error;
  }
  if (!response.ok) {
    const error = new Error(`GitHub API ${response.status}: ${path}`);
    error.code = 'HTTP';
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function getUpstreamIssue(number, options = {}) {
  return fetchJson(`${UPSTREAM}/issues/${number}`, options);
}

function getUpstreamPull(number, options = {}) {
  return fetchJson(`${UPSTREAM}/pulls/${number}`, options);
}

module.exports = {
  BASE,
  UPSTREAM,
  headers,
  fetchJson,
  getUpstreamIssue,
  getUpstreamPull
};
