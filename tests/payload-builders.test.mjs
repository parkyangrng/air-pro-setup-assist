import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GOOGLE_CALENDAR_ACTIONS,
  normalizeWebsite,
  buildAssistantPayload,
  buildReservationSkillPayload,
  buildOrderSkillPayload,
  buildPublishPayload,
  buildAgentProfileUrl,
  selectGoogleConnection
} from '../shared/payload-builders.js';

test('normalizes a website and builds a Paladar-style assistant', () => {
  assert.equal(normalizeWebsite('paladarlatinkitchen.com/'), 'https://paladarlatinkitchen.com');
  const payload = buildAssistantPayload({ name: 'Paladar', website: 'paladarlatinkitchen.com' });
  assert.equal(payload.name, 'Paladar');
  assert.equal(payload.deployments[0].config.channel, 'PBX');
  assert.match(payload.config.scope, /pickup food orders/);
});

test('selects an active Google Calendar connection', () => {
  const selected = selectGoogleConnection({ records: [
    { connectionId: 'old', serviceName: 'googleCalendar', active: false },
    { connectionId: 'ready', serviceName: 'googleCalendar', active: true, refreshable: true }
  ] });
  assert.equal(selected.connectionId, 'ready');
});

test('reservation payload carries all six HAR-confirmed calendar actions', () => {
  const payload = buildReservationSkillPayload({ connectionId: 'calendar-1' });
  const tools = payload.config.tasks[0].tools;
  assert.deepEqual(tools.map((tool) => tool.id), GOOGLE_CALENDAR_ACTIONS);
  assert.ok(tools.every((tool) => tool.connectionId === 'calendar-1'));
});

test('order skill supports demo mode and connected custom action mode', () => {
  assert.equal(buildOrderSkillPayload().config.tasks[0].tools.length, 0);
  const connected = buildOrderSkillPayload({ serviceName: 'orders', actionId: 'createOrder', connectionId: 'conn-1' });
  assert.equal(connected.config.tasks[0].tools[0].id, 'createOrder');
});

test('publish payload updates only the PBX deployment with the selected number', () => {
  const versionRecord = {
    id: 2208,
    versionId: 11189,
    version: 1,
    deployments: [{ id: 4098, channel: 'PBX', version: 1, config: { channel: 'PBX', provider: 'RingEX', phoneNumbers: [] } }]
  };
  const phoneRecord = { id: 'phone-1', number: { e164: '+12165550123', formatted: '(216) 555-0123' } };
  const result = buildPublishPayload({ versionRecord, phoneRecord });
  assert.equal(result.path, '/accounts/~/assistants/2208/versions/11189/publish');
  assert.equal(result.body.deploymentUpdates[0].update.config.phoneNumbers[0].phoneNumberId, 'phone-1');
});

test('builds the agent profile URL from creation response IDs', () => {
  assert.equal(
    buildAgentProfileUrl(2283, 11271),
    'https://assistant.ringcentral.com/workers/2283/details/11271/settings/profile'
  );
  assert.throws(() => buildAgentProfileUrl('not-an-id', 11271), /Worker ID/);
});
