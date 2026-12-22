'use strict';

const {CREATE_REVIEW} = require('./board.cjs');
const REPO = 'PsyGH/XiangshanLab-test';
const TITLE = 'ACT4 任务看板 · XiangshanLab-test';
const PROGRESS = '任务进度';
const DUE = '截止日期（北京时间）';
const VIEW = '按任务进度';
const STATES = {
  available:['待认领','GREEN'], pending:['待确认','YELLOW'], active:['进行中','BLUE'],
  review:['待验收','PURPLE'], changes:['待补充','ORANGE'], ready:['待合并','BLUE'],
  completed:['已完成','GREEN'], closed:['已关闭','GRAY'], invalid:['待修正','RED'], unconfigured:['待配置','GRAY'],
};

async function dedicatedProject(github, repo) {
  if (`${repo.owner}/${repo.repo}` !== REPO) throw new Error('仅允许同步 ACT4 测试仓库');
  let after, viewer, repository;
  const matches = [];
  do {
    ({viewer,repository} = await github.graphql(`query FindProject($owner:String!, $repo:String!, $after:String) {
      viewer { id login projectsV2(first:50, after:$after) {
        pageInfo { hasNextPage endCursor }
        nodes { id number url title public closed owner { id } repositories(first:2) { totalCount nodes { id } } }
      } }
      repository(owner:$owner,name:$repo) { id nameWithOwner visibility }
    }`, {owner:repo.owner,repo:repo.repo,after}));
    if (viewer.login !== repo.owner || repository?.nameWithOwner !== REPO) throw new Error('需要测试仓库所有者的 Projects 授权');
    matches.push(...viewer.projectsV2.nodes.filter(p=>p?.title===TITLE));
    const page = viewer.projectsV2.pageInfo;
    after = page.hasNextPage && page.endCursor;
  } while (after);
  if (matches.length>1) throw new Error('存在多个同名项目，请先核对');
  const project = matches[0] || (await github.graphql(`mutation CreateProject($input:CreateProjectV2Input!) {
    createProjectV2(input:$input) { projectV2 {
      id number url title public closed owner { id } repositories(first:2) { totalCount nodes { id } }
    } }
  }`, {input:{ownerId:viewer.id, repositoryId:repository.id, title:TITLE}})).createProjectV2.projectV2;
  // Never publish a private/internal repository's task metadata to a public board.
  const visibilityOK = project.public === false || (project.public === true && repository.visibility === 'PUBLIC');
  if (project.title!==TITLE || !visibilityOK || project.closed!==false || project.owner.id!==viewer.id ||
      project.repositories.totalCount!==1 || project.repositories.nodes[0]?.id!==repository.id) {
    throw new Error('同名项目须由仓库所有者持有、未关闭且仅关联本测试仓库；公开看板只能同步公开仓库');
  }
  return {project,viewer};
}

async function projectFields(github, projectId) {
  // On a new project, field(name:...) raises NOT_FOUND instead of returning null.
  const fields = new Map();
  let after, view, readme;
  do {
    const {node} = await github.graphql(`query ProjectFields($projectId:ID!, $after:String) {
      node(id:$projectId) { ... on ProjectV2 {
        readme
        fields(first:100, after:$after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            ... on ProjectV2FieldCommon { id name dataType databaseId }
            ... on ProjectV2SingleSelectField { options { id name } }
          }
        }
        views(first:100) { nodes {
          name number layout
          verticalGroupByFields(first:1) { nodes { ... on ProjectV2FieldCommon { id } } }
        } }
      } }
    }`, {projectId,after});
    readme = node.readme || '';
    for (const field of node.fields.nodes) if (field) fields.set(field.name,field);
    view = node.views.nodes.find(v=>v?.name===VIEW);
    after = node.fields.pageInfo.hasNextPage && node.fields.pageInfo.endCursor;
  } while (after);
  const progress = fields.get(PROGRESS), due = fields.get(DUE);
  if ((progress && progress.dataType!=='SINGLE_SELECT') || (due && due.dataType!=='DATE')) {
    throw new Error('任务进度或截止日期字段配置不兼容，请在项目中核对');
  }
  return {progress,due,view,readme};
}

async function syncProject({github,repo,items,info}) {
  const {project,viewer} = await dedicatedProject(github,repo);
  const projectId = project.id;
  const existing = await projectFields(github,projectId);
  const create = async input=>(await github.graphql(`mutation CreateField($input:CreateProjectV2FieldInput!) {
    createProjectV2Field(input:$input) { projectV2Field {
      ... on ProjectV2SingleSelectField { id databaseId options { id name } }
      ... on ProjectV2Field { id dataType }
    } }
  }`, {input:{projectId,...input}})).createProjectV2Field.projectV2Field;
  const progress = existing.progress || await create({name:PROGRESS,dataType:'SINGLE_SELECT',
    singleSelectOptions:Object.values(STATES).map(([name,color])=>({name,color,description:name}))});
  const due = existing.due || await create({name:DUE,dataType:'DATE'});
  const options = new Map(progress.options?.map(o=>[o.name,o.id]));
  if (due.dataType!=='DATE' || Object.values(STATES).some(([name])=>!options.has(name))) {
    throw new Error('任务进度或截止日期字段配置不兼容，请在项目中核对');
  }

  const cards = new Map();
  let after;
  do {
    const {node:{items:page}} = await github.graphql(`query ProjectCards($projectId:ID!, $after:String, $progress:String!, $due:String!) {
      node(id:$projectId) { ... on ProjectV2 { items(first:100, after:$after) {
        pageInfo { hasNextPage endCursor }
        nodes { id content { ... on Issue { id } }
          progress:fieldValueByName(name:$progress) { ... on ProjectV2ItemFieldSingleSelectValue { optionId } }
          due:fieldValueByName(name:$due) { ... on ProjectV2ItemFieldDateValue { date } }
        }
      } } }
    }`, {projectId,after,progress:PROGRESS,due:DUE});
    for (const card of page.nodes) if (card?.content?.id) cards.set(card.content.id,card);
    after = page.pageInfo.hasNextPage && page.pageInfo.endCursor;
  } while (after);

  // Verify new Issue IDs before using an owner-scoped token to add them.
  const missing = items.filter(t=>!cards.has(t.nodeId));
  for (let i=0;i<missing.length;i+=100) {
    const batch = missing.slice(i,i+100);
    const {nodes} = await github.graphql(`query CheckIssues($ids:[ID!]!) {
      nodes(ids:$ids) { ... on Issue { id number repository { nameWithOwner } } }
    }`, {ids:batch.map(t=>t.nodeId)});
    if (batch.some((t,k)=>nodes[k]?.repository?.nameWithOwner!==REPO || nodes[k].id!==t.nodeId || nodes[k].number!==t.number)) {
      throw new Error('任务来源不匹配，拒绝加入项目');
    }
  }
  const current = [];
  for (const task of items) {
    const option = options.get(STATES[task.status]?.[0]);
    if (!option) throw new Error(`未知的任务状态：#${task.number}`);
    const card = cards.get(task.nodeId) || (await github.graphql(`mutation AddIssue($input:AddProjectV2ItemByIdInput!) {
      addProjectV2ItemById(input:$input) { item { id } }
    }`, {input:{projectId,contentId:task.nodeId}})).addProjectV2ItemById.item;
    const set = (fieldId,value)=>github.graphql(`mutation SetField($input:UpdateProjectV2ItemFieldValueInput!) {
      updateProjectV2ItemFieldValue(input:$input) { clientMutationId }
    }`, {input:{projectId,itemId:card.id,fieldId,value}});
    if (card.progress?.optionId!==option) await set(progress.id,{singleSelectOptionId:option});
    else current.push(`#${task.number}:${task.status}`);
    const date = Number.isFinite(task.due) ? new Date(task.due+8*3600000).toISOString().slice(0,10) : null;
    if (date && date!==card.due?.date) await set(due.id,{date});
    if (!date && card.due?.date) await github.graphql(`mutation ClearDate($input:ClearProjectV2ItemFieldValueInput!) {
      clearProjectV2ItemFieldValue(input:$input) { clientMutationId }
    }`, {input:{projectId,itemId:card.id,fieldId:due.id}});
  }

  // GraphQL view creation does not currently expose vertical grouping.
  let view = existing.view;
  if (!view && progress.databaseId) {
    try {
      await github.request('POST /users/{user_id}/projectsV2/{project_number}/views', {
        user_id:viewer.login, project_number:project.number, name:VIEW, layout:'board',
        vertical_group_by:[progress.databaseId], headers:{'X-GitHub-Api-Version':'2026-03-10'},
      });
      ({view} = await projectFields(github,projectId));
    } catch (error) {
      console.warn(`任务已同步，无法创建分栏视图（${error.status || '请求失败'}），可在项目中按「${PROGRESS}」分栏。`);
    }
  }
  const grouped = view?.layout === 'BOARD_LAYOUT' && view.verticalGroupByFields?.nodes[0]?.id === progress.id;
  // Publishing uses the Issue author's identity. Project write access is unnecessary.
  if (!existing.readme.includes(CREATE_REVIEW)) {
    const guide = `**[创建 Review 任务（仅限授权成员）](${CREATE_REVIEW})**\n\n` +
      '点击卡片进入任务 Issue，在评论中申请认领或验收。任务进度和截止日期由机器人根据 Issue 和交付 PR 自动更新。';
    const readme = existing.readme ? `${existing.readme}\n\n${guide}` : guide;
    await github.graphql(`mutation PublishGuide($input:UpdateProjectV2Input!) {
      updateProjectV2(input:$input) { projectV2 { id } }
    }`, {input:{projectId,readme}});
  }
  const url = view?.number ? `${project.url}/views/${view.number}` : project.url;
  info?.(`ACT4 任务看板：${url}（已同步 ${items.length} 项任务）`);
  info?.(`ACT4 分栏：${grouped ? '任务进度' : '未确认'}；已有卡片进度一致：${current.slice(0,20).join(',')}`);
  return {url,number:project.number};
}
module.exports = {syncProject};
