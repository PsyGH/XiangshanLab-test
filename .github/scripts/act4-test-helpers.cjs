const BOT = 'github-actions[bot]';

function comment({id, body, login = 'alice', createdAt = new Date().toISOString(), type = 'User'}) {
  return {
    id,
    body,
    user: {login, type},
    created_at: createdAt
  };
}

function botComment({id, body, createdAt = new Date().toISOString()}) {
  return comment({id, body, login: BOT, createdAt, type: 'Bot'});
}

function makeHarness(options = {}) {
  const issue = {
    number: options.number || 1,
    title: options.title || '[ACT4 TASK] Zicfiss: add tests',
    state: options.state || 'open',
    body: options.body || '',
    user: {login: options.author || 'xyz517'},
    assignees: (options.assignees || []).map(login => ({login})),
    labels: []
  };
  const comments = [...(options.comments || [])];
  if (options.comment) comments.push(options.comment);
  const messages = [];
  const updates = [];
  const failures = [];
  const warnings = [];
  const addedLabels = [];
  const removedLabels = [];
  let nextId = 1000;
  let tick = 0;

  function stamp() {
    const base = Date.parse(options.baseTime || '2026-12-15T08:00:00.000Z');
    return new Date(base + (tick += 1) * 1000).toISOString();
  }

  const listComments = async () => ({data: comments.slice()});
  const listForRepo = async () => ({data: options.issues || [issue]});

  const github = {
    rest: {
      issues: {
        listComments,
        listForRepo,
        get: async () => ({
          data: {
            ...issue,
            assignees: issue.assignees.map(item => ({...item}))
          }
        }),
        createComment: async ({body}) => {
          const created = botComment({id: nextId, body, createdAt: stamp()});
          nextId += 1;
          comments.push(created);
          messages.push(body);
          return {data: created};
        },
        updateComment: async ({comment_id, body}) => {
          const target = comments.find(item => item.id === comment_id);
          if (target) target.body = body;
          updates.push({comment_id, body});
          return {data: target};
        },
        addAssignees: async ({assignees}) => {
          if (options.addAssigneesError) throw options.addAssigneesError;
          for (const login of assignees) {
            if (!issue.assignees.some(item => item.login === login)) issue.assignees.push({login});
          }
          return {data: issue};
        },
        removeAssignees: async ({assignees}) => {
          if (options.removeAssigneesError) throw options.removeAssigneesError;
          issue.assignees = issue.assignees.filter(item => !assignees.includes(item.login));
          return {data: issue};
        },
        addLabels: async ({labels}) => {
          if (options.addLabelsError) throw options.addLabelsError;
          addedLabels.push(...labels);
          return {data: []};
        },
        removeLabel: async ({name}) => {
          removedLabels.push(name);
          return {data: []};
        },
        removeLabels: async ({labels}) => {
          removedLabels.push(...labels);
          return {data: []};
        },
        update: async (patch) => {
          Object.assign(issue, patch);
          return {data: issue};
        }
      }
    },
    paginate: async (fn, params) => (await fn(params)).data
  };

  const context = {
    repo: {owner: 'OpenXiangShan', repo: 'XiangShanLab'},
    eventName: options.eventName || 'issue_comment',
    payload: {
      issue,
      comment: options.comment,
      repository: {default_branch: 'master'}
    }
  };

  const core = {
    warning: message => warnings.push(message),
    setFailed: message => failures.push(message)
  };

  return {
    github,
    context,
    core,
    issue,
    comments,
    messages,
    updates,
    failures,
    warnings,
    addedLabels,
    removedLabels
  };
}

function fakeFetch(routes) {
  return async (url) => {
    const path = String(url).replace('https://api.github.com', '');
    const entry = routes[path];
    if (!entry) throw new Error(`unexpected fetch: ${path}`);
    if (entry.error) throw entry.error;
    return {
      ok: entry.status >= 200 && entry.status < 300,
      status: entry.status,
      headers: {get: name => entry.headers?.[name] ?? null},
      json: async () => entry.json
    };
  };
}

function rateLimitedError() {
  const error = new Error('GitHub API rate limit exceeded');
  error.code = 'RATE_LIMIT';
  return error;
}

module.exports = {
  BOT,
  comment,
  botComment,
  makeHarness,
  fakeFetch,
  rateLimitedError
};
