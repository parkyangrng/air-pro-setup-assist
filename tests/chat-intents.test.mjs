import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isNewAgentSetupRequest,
  isAffirmative,
  isNegative
} from '../shared/chat-intents.js';

test('recognizes requests to create or set up a new agent', () => {
  for (const message of [
    'I want to setup a new agent',
    'Can you create an assistant?',
    'Build me a new agent',
    'new agent'
  ]) {
    assert.equal(isNewAgentSetupRequest(message), true, message);
  }
});

test('does not confuse agent lookup requests with setup', () => {
  assert.equal(isNewAgentSetupRequest('describe agent SMS Test'), false);
  assert.equal(isNewAgentSetupRequest('list agents'), false);
  assert.equal(isNewAgentSetupRequest('open agent profile'), false);
});

test('recognizes explicit handoff responses', () => {
  assert.equal(isAffirmative('Yes, please'), true);
  assert.equal(isAffirmative('yes please!'), true);
  assert.equal(isAffirmative('go ahead'), true);
  assert.equal(isNegative('No thanks.'), true);
  assert.equal(isNegative('not now'), true);
  assert.equal(isNegative('maybe later'), false);
});
