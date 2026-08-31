import test from 'node:test';
import assert from 'node:assert/strict';
import {
  agentRecords,
  findAgent,
  parseDescribeAgentName,
  formatAgentList,
  formatAgentDescription
} from '../shared/agent-chat.js';

const agents = [
  { id: 2283, name: 'Paladar', version: 2, published: true },
  { id: 2284, name: 'Demo Bistro', version: 1, published: false },
  { id: 2285, name: 'SMS Test', version: 1, published: false }
];

test('normalizes Nova agent response shapes', () => {
  assert.deepEqual(agentRecords({ records: agents }), agents);
  assert.deepEqual(agentRecords(agents), agents);
  assert.deepEqual(agentRecords({}), []);
});

test('formats the Nova agent list with status and IDs', () => {
  const text = formatAgentList(agents);
  assert.match(text, /Paladar · ID 2283 · v2 · published/);
  assert.match(text, /Demo Bistro · ID 2284 · v1 · draft/);
});

test('finds exact and partial agent names case-insensitively', () => {
  assert.equal(findAgent(agents, 'paladar').id, 2283);
  assert.equal(findAgent(agents, 'bistro').id, 2284);
  assert.equal(findAgent(agents, 'missing'), null);
});

test('parses quoted agent names in describe commands', () => {
  assert.equal(parseDescribeAgentName('describe agent "SMS Test"'), 'SMS Test');
  assert.equal(parseDescribeAgentName('describe the agent “SMS Test”'), 'SMS Test');
  assert.equal(parseDescribeAgentName('describe "SMS Test"'), 'SMS Test');
  assert.equal(parseDescribeAgentName('describe SMS Test agent'), 'SMS Test');
  assert.equal(findAgent(agents, parseDescribeAgentName('describe agent "SMS Test"')).id, 2285);
});

test('describes the current agent profile', () => {
  const description = formatAgentDescription(agents[0], {
    version: 3,
    published: true,
    config: {
      primaryLanguage: 'en-US',
      greetingPhrase: 'Welcome to Paladar.',
      scope: 'Handles reservations and pickup orders.'
    },
    agents: [{ name: 'Reservation' }, { name: 'Food Order' }]
  });
  assert.match(description, /Version: 3/);
  assert.match(description, /Welcome to Paladar/);
  assert.match(description, /Skills: Reservation, Food Order/);
});
