export function agentRecords(response) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.records)) return response.records;
  if (Array.isArray(response?.data)) return response.data;
  return [];
}

export function formatAgentList(agents) {
  if (!agents.length) return 'Nova returned no agents for this account.';
  const rows = agents.slice(0, 50).map((agent, index) => {
    const status = agent.published ? 'published' : 'draft';
    const version = agent.version != null ? ` · v${agent.version}` : '';
    return `${index + 1}. ${agent.name || 'Unnamed agent'} · ID ${agent.id ?? 'unknown'}${version} · ${status}`;
  });
  if (agents.length > 50) rows.push(`…and ${agents.length - 50} more.`);
  return `Agents from Nova (${agents.length}):\n${rows.join('\n')}`;
}

export function findAgent(agents, requestedName) {
  const target = String(requestedName || '').trim().toLowerCase();
  if (!target) return null;
  return agents.find((agent) => String(agent.name || '').trim().toLowerCase() === target)
    || agents.find((agent) => String(agent.name || '').trim().toLowerCase().includes(target))
    || null;
}

export function parseDescribeAgentName(message) {
  const match = String(message || '').trim().match(/^describe\s+(?:the\s+)?(?:agent\s+)?(.+)$/i);
  if (!match) return null;
  let name = match[1].trim().replace(/[?.!]+$/, '').trim();
  name = name.replace(/\s+agent$/i, '').trim();
  const quotePairs = [['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']];
  for (const [open, close] of quotePairs) {
    if (name.startsWith(open) && name.endsWith(close) && name.length >= 2) {
      name = name.slice(open.length, -close.length).trim();
      break;
    }
  }
  return name || null;
}

export function formatAgentDescription(agent, versionRecord) {
  const source = versionRecord || agent;
  const config = source?.config || agent?.config || {};
  const skills = source?.agents || agent?.agents || [];
  const lines = [
    `${agent?.name || 'Unnamed agent'} (ID ${agent?.id ?? 'unknown'})`,
    `Status: ${(source?.published ?? agent?.published) ? 'published' : 'draft'}`,
    `Version: ${source?.version ?? agent?.version ?? 'unknown'}`,
    `Primary language: ${config.primaryLanguage || 'not specified'}`,
    `Greeting: ${config.greetingPhrase || config.textGreetingPhrase || 'not specified'}`
  ];
  if (config.scope) lines.push(`Description: ${String(config.scope).slice(0, 1400)}`);
  if (Array.isArray(skills) && skills.length) {
    lines.push(`Skills: ${skills.map((skill) => skill.name || skill.type).filter(Boolean).join(', ') || 'not named'}`);
  }
  return lines.join('\n');
}
