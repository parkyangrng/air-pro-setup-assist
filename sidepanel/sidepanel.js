import { request, authStatus, openPortal, openDebugWindow, showAgentProfile, claudeChat } from '../shared/nova-api.js';
import {
  buildAssistantPayload,
  buildFaqSkillPayload,
  buildReservationSkillPayload,
  buildOrderSkillPayload,
  buildPhoneSearchPayload,
  buildPublishPayload,
  buildAgentProfileUrl,
  currentVersion,
  normalizeWebsite,
  selectGoogleConnection
} from '../shared/payload-builders.js';
import {
  agentRecords,
  formatAgentList,
  findAgent,
  parseDescribeAgentName,
  formatAgentDescription
} from '../shared/agent-chat.js';
import {
  isNewAgentSetupRequest,
  isAffirmative,
  isNegative
} from '../shared/chat-intents.js';

const STATE_KEY = 'airProSetupState';
const CLAUDE_SETTINGS_KEY = 'airProClaudeSettings';
const DEFAULT_STATE = {
  activeView: 'setup',
  currentStep: 1,
  completed: [],
  name: 'Paladar',
  website: 'https://paladarlatinkitchen.com',
  selectedSkills: { faq: true, reservation: true, order: true },
  assistantId: null,
  versionId: null,
  faqSkillId: null,
  reservationSkillId: null,
  orderSkillId: null,
  calendarConnection: null,
  phoneRecords: [],
  published: false,
  phoneConnected: false,
  pendingChatAction: null,
  chatMessages: [{
    role: 'assistant',
    text: 'I can guide the AIR Pro setup. Ask me to list agents, describe an agent, show setup status, configure skills, publish, or open debug information.'
  }]
};

let state = { ...DEFAULT_STATE };
let claudeSettings = { enabled: false, apiKey: '', model: 'claude-sonnet-4-20250514' };
let toastTimer;
let chatIsResponding = false;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

async function loadState() {
  const stored = await chrome.storage.local.get([STATE_KEY, CLAUDE_SETTINGS_KEY]);
  state = {
    ...DEFAULT_STATE,
    ...(stored[STATE_KEY] || {}),
    selectedSkills: {
      ...DEFAULT_STATE.selectedSkills,
      ...(stored[STATE_KEY]?.selectedSkills || {})
    },
    chatMessages: Array.isArray(stored[STATE_KEY]?.chatMessages)
      ? stored[STATE_KEY].chatMessages.slice(-60)
      : [...DEFAULT_STATE.chatMessages]
  };
  claudeSettings = {
    ...claudeSettings,
    ...(stored[CLAUDE_SETTINGS_KEY] || {})
  };
}

async function saveState() {
  await chrome.storage.local.set({ [STATE_KEY]: state });
}

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 3200);
}

function celebratePublish() {
  const layer = $('#confetti');
  const colors = ['#ff6c00', '#ff9b42', '#ffc400', '#ffe0c7', '#26a879', '#8f3b00'];
  const pieces = [];
  for (let index = 0; index < 90; index += 1) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    piece.style.setProperty('--left', `${Math.random() * 100}%`);
    piece.style.setProperty('--width', `${5 + Math.random() * 6}px`);
    piece.style.setProperty('--height', `${8 + Math.random() * 9}px`);
    piece.style.setProperty('--color', colors[index % colors.length]);
    piece.style.setProperty('--drift', `${-90 + Math.random() * 180}px`);
    piece.style.setProperty('--rotation', `${360 + Math.random() * 900}deg`);
    piece.style.setProperty('--duration', `${1.8 + Math.random() * 1.5}s`);
    piece.style.setProperty('--delay', `${Math.random() * 0.45}s`);
    pieces.push(piece);
  }
  layer.replaceChildren(...pieces);
  toast('Your agent is live and connected to its phone number!');
  setTimeout(() => layer.replaceChildren(), 4200);
}

function showResult(selector, message, type = 'success') {
  const element = $(selector);
  element.hidden = false;
  element.className = `result ${type === 'success' ? '' : type}`.trim();
  element.textContent = message;
}

function setBusy(button, busy, busyLabel = 'Working…') {
  if (!button.dataset.label) button.dataset.label = button.textContent;
  button.disabled = busy || button.dataset.locked === 'true';
  button.textContent = busy ? busyLabel : button.dataset.label;
}

function render() {
  renderView();
  if (!state.assistantId) $('#agentSummary').hidden = true;
  if (!state.faqSkillId) $('#skillResult').hidden = true;
  if (!state.reservationSkillId) $('#reservationResult').hidden = true;
  if (!state.orderSkillId) $('#orderResult').hidden = true;
  if (!state.published) $('#publishResult').hidden = true;
  if (!state.calendarConnection) {
    $('#calendarStatus').textContent = 'No connection checked yet.';
    $('#calendarStatus').className = 'empty-state';
  }
  $$('.step-card').forEach((card) => {
    card.hidden = Number(card.dataset.step) !== Number(state.currentStep);
  });

  $('#progress').innerHTML = '';
  for (let step = 1; step <= 6; step += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = `Go to step ${step}`;
    if (state.completed.includes(step)) button.classList.add('complete');
    if (state.currentStep === step) button.classList.add('active');
    button.addEventListener('click', () => goTo(step));
    $('#progress').appendChild(button);
  }

  $('#agentName').value = state.name || '';
  $('#website').value = state.website || '';
  $('#skillFaq').checked = state.selectedSkills.faq;
  $('#skillReservation').checked = state.selectedSkills.reservation;
  $('#skillOrder').checked = state.selectedSkills.order;

  const createAgentButton = $('#createAgent');
  createAgentButton.dataset.locked = String(Boolean(state.assistantId));
  createAgentButton.disabled = Boolean(state.assistantId);
  createAgentButton.textContent = state.assistantId ? 'Agent already created' : 'Create AIR Pro agent';
  createAgentButton.dataset.label = createAgentButton.textContent;
  if (state.assistantId) {
    showResult('#agentSummary', `Created ${state.name} · assistant ${state.assistantId}`, 'info');
  }
  const hasAgentLink = Boolean(state.assistantId && state.versionId);
  $('#agentShortcut').hidden = !hasAgentLink;
  $('#agentShortcutText').textContent = hasAgentLink
    ? `${state.name} created · worker ${state.assistantId}`
    : 'Agent created';
  if (state.calendarConnection) renderCalendarConnection(state.calendarConnection);
  const reservationButton = $('#createReservation');
  reservationButton.dataset.locked = String(Boolean(state.reservationSkillId));
  reservationButton.disabled = Boolean(state.reservationSkillId)
    || !state.calendarConnection
    || !state.selectedSkills.reservation;
  if (state.reservationSkillId) {
    showResult('#reservationResult', `Reservation skill created · ${state.reservationSkillId}`);
    reservationButton.disabled = true;
  }
  const orderButton = $('#createOrderSkill');
  orderButton.dataset.locked = String(Boolean(state.orderSkillId));
  orderButton.disabled = Boolean(state.orderSkillId);
  if (state.orderSkillId) showResult('#orderResult', `Food order skill created · ${state.orderSkillId}`);
  if (state.published) {
    showResult('#publishResult', state.phoneConnected
      ? 'Published and connected to the selected phone number.'
      : 'Published without a phone number.', state.phoneConnected ? 'success' : 'info');
  }
  renderPhoneOptions();
  renderChat();
  renderClaudeSettings();
}

function renderClaudeSettings() {
  $('#claudeEnabled').checked = Boolean(claudeSettings.enabled);
  $('#claudeApiKey').value = '';
  $('#claudeApiKey').placeholder = claudeSettings.apiKey ? 'Saved key · enter a new key to replace' : 'sk-ant-…';
  $('#claudeModel').value = claudeSettings.model || 'claude-sonnet-4-20250514';
  $('#claudeBadge').textContent = claudeSettings.enabled ? 'On' : 'Off';
  $('#claudeBadge').classList.toggle('on', Boolean(claudeSettings.enabled));
}

function renderView() {
  const chatActive = state.activeView === 'chat';
  $('#setupView').hidden = chatActive;
  $('#chatView').hidden = !chatActive;
  $('#showSetup').classList.toggle('active', !chatActive);
  $('#showChat').classList.toggle('active', chatActive);
}

function renderChat() {
  const container = $('#chatMessages');
  container.replaceChildren(...(state.chatMessages || []).map((message) => {
    const bubble = document.createElement('div');
    bubble.className = `chat-message ${message.role === 'user' ? 'user' : 'assistant'}`;
    bubble.textContent = message.text;
    return bubble;
  }));
  scrollChatToBottom();
}

function scrollChatToBottom(behavior = 'auto') {
  const container = $('#chatMessages');
  if (!container) return;
  requestAnimationFrame(() => {
    container.scrollTo({ top: container.scrollHeight, behavior });
    requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight;
    });
  });
}

function setChatBusy(busy) {
  chatIsResponding = busy;
  $('#chatMessages').setAttribute('aria-busy', String(busy));
  $('#chatInput').disabled = busy;
  $('#chatSend').disabled = busy;
  $$('[data-chat]').forEach((button) => { button.disabled = busy; });
}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function printAssistantMessage(text) {
  const message = String(text || '');
  const container = $('#chatMessages');
  const bubble = document.createElement('div');
  bubble.className = 'chat-message assistant printing';
  container.appendChild(bubble);

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const chunkSize = reducedMotion ? message.length : Math.max(2, Math.ceil(message.length / 180));
  for (let index = chunkSize; index < message.length + chunkSize; index += chunkSize) {
    bubble.textContent = message.slice(0, Math.min(index, message.length));
    scrollChatToBottom();
    if (!reducedMotion) await wait(12);
  }

  bubble.classList.remove('printing');
  state.chatMessages = [...(state.chatMessages || []), { role: 'assistant', text: message }].slice(-60);
  await saveState();
  renderChat();
}

async function setActiveView(view) {
  state.activeView = view === 'chat' ? 'chat' : 'setup';
  await saveState();
  renderView();
  if (state.activeView === 'chat') renderChat();
}

function setupStatusText() {
  const labels = [
    state.completed.includes(1) ? '✓ Agent named' : '○ Agent name',
    state.assistantId ? `✓ Agent created (${state.assistantId})` : '○ Company website and agent',
    state.faqSkillId ? '✓ Website FAQ' : '○ Website FAQ',
    state.reservationSkillId ? '✓ Google Calendar reservation' : '○ Google Calendar reservation',
    state.orderSkillId ? '✓ Food order skill' : '○ Food order skill',
    state.phoneConnected ? '✓ Phone connected and published' : (state.published ? '◐ Published without phone' : '○ Phone and publish')
  ];
  return `Current setup status:\n${labels.join('\n')}`;
}

async function addChatMessage(role, text) {
  state.chatMessages = [...(state.chatMessages || []), { role, text }].slice(-60);
  await saveState();
  renderChat();
}

function prepareNewAgentWizard() {
  state.currentStep = 1;
  state.completed = [];
  state.name = '';
  state.website = '';
  state.selectedSkills = { ...DEFAULT_STATE.selectedSkills };
  state.assistantId = null;
  state.versionId = null;
  state.faqSkillId = null;
  state.reservationSkillId = null;
  state.orderSkillId = null;
  state.calendarConnection = null;
  state.phoneRecords = [];
  state.published = false;
  state.phoneConnected = false;
}

async function fetchAgents() {
  return agentRecords(await request('/accounts/~/assistants'));
}

async function describeAgent(requestedName) {
  const agents = await fetchAgents();
  const agent = findAgent(agents, requestedName);
  if (!agent) {
    const names = agents.slice(0, 15).map((item) => item.name).filter(Boolean);
    return names.length
      ? `I could not find “${requestedName}”. Available agents include: ${names.join(', ')}.`
      : `I could not find “${requestedName}”, and Nova returned no agents.`;
  }

  let versionRecord = null;
  try {
    const versions = await request(`/accounts/~/assistants/${agent.id}/versions`);
    versionRecord = currentVersion(versions);
  } catch (_error) {
    // The list record still provides a useful basic description.
  }
  return formatAgentDescription(agent, versionRecord);
}

function claudeSetupContext() {
  return {
    agentName: state.name || null,
    agentCreated: Boolean(state.assistantId),
    currentStep: state.currentStep,
    completedSteps: state.completed,
    faqConfigured: Boolean(state.faqSkillId),
    reservationConfigured: Boolean(state.reservationSkillId),
    orderConfigured: Boolean(state.orderSkillId),
    published: Boolean(state.published),
    phoneConnected: Boolean(state.phoneConnected)
  };
}

async function handleChat(text) {
  const message = String(text || '').trim();
  if (!message) return;
  if (chatIsResponding) {
    toast('Please wait for the current reply to finish.');
    return;
  }

  setChatBusy(true);
  let handoffToSetup = false;
  try {
    await addChatMessage('user', message);
    const normalized = message.toLowerCase();
    let reply;

    try {
      if (state.pendingChatAction === 'start_new_agent') {
        if (isAffirmative(message)) {
          state.pendingChatAction = null;
          prepareNewAgentWizard();
          handoffToSetup = true;
          reply = 'Great — I’ll open Setup Assist at step 1 so you can create the new agent with step-by-step guidance.';
        } else if (isNegative(message)) {
          state.pendingChatAction = null;
          reply = 'No problem. We’ll stay in chat, and your current setup remains unchanged.';
        } else {
          reply = 'Please answer yes or no: may I take you to Setup Assist and start the step-by-step new-agent wizard?';
        }
      } else {
        const requestedName = parseDescribeAgentName(message);
        if (requestedName) {
          reply = await describeAgent(requestedName);
        } else if (/\b(?:list|show)\b.*\bagents?\b|\b(?:what|which)\s+agents?\b/.test(normalized)) {
          reply = formatAgentList(await fetchAgents());
        } else if (isNewAgentSetupRequest(message)) {
          state.pendingChatAction = 'start_new_agent';
          reply = 'Would you like me to take you to Setup Assist and start the step-by-step new-agent wizard? Reply yes or no. This resets only the local wizard and does not delete existing RingCentral agents.';
        } else if (/\b(status|progress|what.*next|next step)\b/.test(normalized)) {
          reply = setupStatusText();
        } else if (/\b(debug|diagnostic|log|api calls?)\b/.test(normalized)) {
          await openDebugWindow();
          reply = 'I opened the sanitized debug window. It shows session metadata and API call status without displaying tokens or request/response bodies.';
        } else if (/\b(skill|profile)\b/.test(normalized) && /\b(open|page|agent)\b/.test(normalized)) {
          if (state.assistantId && state.versionId) {
            await openPortal(buildAgentProfileUrl(state.assistantId, state.versionId));
            reply = `Opened the agent profile for ${state.name}.`;
          } else {
            reply = 'Create the agent first. Its worker ID and version ID are required for the agent-profile link.';
          }
        } else if (/\b(reserv|calendar|booking)\b/.test(normalized)) {
          state.currentStep = 4;
          reply = 'Reservation setup is ready in step 4. Switch to Setup Assist to find a Google Calendar connection and create the skill.';
        } else if (/\b(order|food|pickup|backend)\b/.test(normalized)) {
          state.currentStep = 5;
          reply = 'Food-order setup is ready in step 5. Switch to Setup Assist to test the dummy backend or attach a custom AIR action.';
        } else if (/\b(phone|number|publish|launch)\b/.test(normalized)) {
          state.currentStep = 6;
          reply = 'Phone connection and publishing are in step 6. Selecting the setup action writes directly to the RingCentral account.';
        } else if (/\b(name|website)\b/.test(normalized)) {
          state.currentStep = state.assistantId ? 2 : 1;
          reply = state.assistantId
            ? `${state.name} already exists in this setup. You can open its agent profile from the shortcut above.`
            : 'Start with the agent name in step 1, then add the company website in step 2.';
        } else if (claudeSettings.enabled) {
          reply = await claudeChat(
            state.chatMessages.slice(-16),
            claudeSetupContext()
          );
        } else {
          reply = 'I can list agents, describe a named agent, route you to setup steps, open the agent profile or debug logs, and report status. Enable Claude above for free-form conversation.';
        }
      }
    } catch (error) {
      reply = `I could not complete that request: ${error.message}`;
    }

    await saveState();
    await printAssistantMessage(reply);
    if (handoffToSetup) {
      await wait(500);
      await setActiveView('setup');
      render();
      $('#agentName').focus();
    }
  } finally {
    setChatBusy(false);
  }
}

async function goTo(step) {
  state.currentStep = Math.max(1, Math.min(6, Number(step)));
  await saveState();
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function completeStep(step, next = step + 1) {
  if (!state.completed.includes(step)) state.completed.push(step);
  state.currentStep = Math.min(6, next);
  await saveState();
  render();
}

async function refreshAuth() {
  const status = await authStatus();
  const banner = $('#authBanner');
  banner.className = `auth-banner ${status?.ok ? 'connected' : 'error'}`;
  $('#authText').textContent = status?.ok
    ? 'Connected to your current AIR Pro session'
    : 'Open or refresh assistant.ringcentral.com to connect';
}

function requireAssistant() {
  if (!state.assistantId) throw new Error('Create the agent in step 2 first.');
}

function renderCalendarConnection(connection) {
  $('#calendarStatus').textContent = `${connection.name || 'Google Calendar'}${connection.active === false ? ' · inactive' : ' · connected'}`;
  $('#calendarStatus').className = 'result info';
  $('#createReservation').disabled = Boolean(state.reservationSkillId) || !state.selectedSkills.reservation;
}

function renderPhoneOptions() {
  const select = $('#phoneNumber');
  const selected = select.value;
  select.innerHTML = '<option value="">Choose a number</option>';
  for (const record of state.phoneRecords || []) {
    const option = document.createElement('option');
    option.value = String(record.id);
    option.textContent = record.number?.formatted || record.number?.e164 || record.phoneNumber || record.id;
    select.appendChild(option);
  }
  if ([...select.options].some((option) => option.value === selected)) select.value = selected;
  $('#publishWithNumber').disabled = !select.value;
}

$('#saveName').addEventListener('click', async () => {
  const name = $('#agentName').value.trim();
  if (!name) return toast('Enter an agent name.');
  state.name = name;
  await completeStep(1, 2);
});

$('#createAgent').addEventListener('click', async () => {
  const button = $('#createAgent');
  try {
    const website = normalizeWebsite($('#website').value);
    state.website = website;
    const payload = buildAssistantPayload({ name: state.name, website });
    setBusy(button, true, 'Creating agent…');
    const created = await request('/accounts/~/assistants', { method: 'POST', body: payload });
    state.assistantId = created.id;
    state.versionId = created.versionId;
    showResult('#agentSummary', `Created ${created.name || state.name} · assistant ${created.id}`);
    await completeStep(2, 3);
  } catch (error) {
    showResult('#agentSummary', error.message, 'error');
  } finally {
    setBusy(button, false);
  }
});

$('#configureSkills').addEventListener('click', async () => {
  const button = $('#configureSkills');
  try {
    requireAssistant();
    state.selectedSkills = {
      faq: $('#skillFaq').checked,
      reservation: $('#skillReservation').checked,
      order: $('#skillOrder').checked
    };
    setBusy(button, true, 'Adding skills…');
    if (state.selectedSkills.faq && !state.faqSkillId) {
      const created = await request(`/accounts/~/assistants/${state.assistantId}/agents`, {
        method: 'POST',
        body: buildFaqSkillPayload({ website: state.website })
      });
      state.faqSkillId = created.id;
    }
    showResult('#skillResult', state.selectedSkills.faq
      ? 'Website FAQ added. Reservation and order skills continue in the next steps.'
      : 'Skill choices saved. Reservation and order skills continue in the next steps.');
    await completeStep(3, state.selectedSkills.reservation ? 4 : 5);
  } catch (error) {
    showResult('#skillResult', error.message, 'error');
  } finally {
    setBusy(button, false);
  }
});

$('#findCalendar').addEventListener('click', async () => {
  const button = $('#findCalendar');
  try {
    setBusy(button, true, 'Checking connections…');
    const response = await request('/integration/connections');
    const connection = selectGoogleConnection(response);
    if (!connection) throw new Error('No Google Calendar connection found. Open integrations, connect Google Calendar, then retry.');
    state.calendarConnection = {
      connectionId: connection.connectionId || connection.id,
      name: connection.name || 'Google Calendar',
      active: connection.active
    };
    await saveState();
    renderCalendarConnection(state.calendarConnection);
  } catch (error) {
    $('#calendarStatus').textContent = error.message;
    $('#calendarStatus').className = 'result error';
  } finally {
    setBusy(button, false);
  }
});

$('#createReservation').addEventListener('click', async () => {
  const button = $('#createReservation');
  try {
    requireAssistant();
    const connectionId = state.calendarConnection?.connectionId;
    setBusy(button, true, 'Creating skill…');
    const created = await request(`/accounts/~/assistants/${state.assistantId}/agents`, {
      method: 'POST',
      body: buildReservationSkillPayload({ connectionId })
    });
    state.reservationSkillId = created.id;
    showResult('#reservationResult', `Reservation skill created · ${created.id}`);
    await completeStep(4, 5);
  } catch (error) {
    showResult('#reservationResult', error.message, 'error');
  } finally {
    setBusy(button, false);
  }
});

$('#testOrder').addEventListener('click', async () => {
  const button = $('#testOrder');
  try {
    setBusy(button, true, 'Sending order…');
    const base = $('#backendUrl').value.trim().replace(/\/$/, '');
    const items = $('#testItems').value.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => ({ description: line }));
    const response = await fetch(`${base}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { name: $('#testCustomer').value.trim(), phone: $('#testPhone').value.trim() },
        pickupTime: 'ASAP',
        items,
        notes: 'Created from AIR Pro Setup Assist test console'
      })
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || `Backend returned ${response.status}.`);
    showResult('#orderResult', `Dummy backend accepted order ${body.orderId}.`);
  } catch (error) {
    showResult('#orderResult', `${error.message} Start the included server with “npm start” in mock-order-backend.`, 'error');
  } finally {
    setBusy(button, false);
  }
});

$('#createOrderSkill').addEventListener('click', async () => {
  const button = $('#createOrderSkill');
  try {
    requireAssistant();
    if (!state.selectedSkills.order) {
      await completeStep(5, 6);
      return;
    }
    const integration = {
      serviceName: $('#orderServiceName').value.trim(),
      actionId: $('#orderActionId').value.trim(),
      connectionId: $('#orderConnectionId').value.trim()
    };
    const supplied = Object.values(integration).filter(Boolean).length;
    if (supplied > 0 && supplied < 3) throw new Error('Provide service name, action ID, and connection ID together.');
    setBusy(button, true, 'Creating skill…');
    const created = await request(`/accounts/~/assistants/${state.assistantId}/agents`, {
      method: 'POST',
      body: buildOrderSkillPayload(integration)
    });
    state.orderSkillId = created.id;
    showResult('#orderResult', supplied === 3
      ? `Food order skill connected · ${created.id}`
      : `Food order demo skill created · ${created.id}. Add a public custom action before production.`,
      supplied === 3 ? 'success' : 'info');
    await completeStep(5, 6);
  } catch (error) {
    showResult('#orderResult', error.message, 'error');
  } finally {
    setBusy(button, false);
  }
});

$('#loadNumbers').addEventListener('click', async () => {
  const button = $('#loadNumbers');
  try {
    setBusy(button, true, 'Loading numbers…');
    const response = await request('/accounts/~/phone-numbers/search', {
      method: 'POST',
      body: buildPhoneSearchPayload()
    });
    state.phoneRecords = response?.records || [];
    await saveState();
    renderPhoneOptions();
    if (!state.phoneRecords.length) showResult('#publishResult', 'No phone numbers are available on this account.', 'info');
  } catch (error) {
    showResult('#publishResult', error.message, 'error');
  } finally {
    setBusy(button, false);
  }
});

$('#phoneNumber').addEventListener('change', () => {
  $('#publishWithNumber').disabled = !$('#phoneNumber').value;
});

async function publish(phoneRecord) {
  requireAssistant();
  const versions = await request(`/accounts/~/assistants/${state.assistantId}/versions`);
  const versionRecord = currentVersion(versions);
  const publishRequest = buildPublishPayload({ versionRecord, phoneRecord });
  const result = await request(publishRequest.path, { method: 'POST', body: publishRequest.body });
  state.versionId = versionRecord?.versionId || state.versionId;
  state.published = Boolean(result?.published ?? true);
  state.phoneConnected = Boolean(phoneRecord);
  if (!state.completed.includes(6)) state.completed.push(6);
  await saveState();
  showResult('#publishResult', phoneRecord
    ? `Published and connected to ${phoneRecord.number?.formatted || phoneRecord.number?.e164}.`
    : 'Published without a phone number. Connect one before using voice calls.', phoneRecord ? 'success' : 'info');
  render();
  if (phoneRecord && state.published) {
    celebratePublish();
    await new Promise((resolve) => setTimeout(resolve, 900));
    try {
      await showAgentProfile(state.assistantId, state.versionId);
    } catch (error) {
      toast(`Published successfully, but the agent profile could not be refreshed: ${error.message}`);
    }
  }
}

$('#publishWithNumber').addEventListener('click', async () => {
  const button = $('#publishWithNumber');
  try {
    const selected = state.phoneRecords.find((record) => String(record.id) === $('#phoneNumber').value);
    if (!selected) throw new Error('Choose a phone number first.');
    const label = selected.number?.formatted || selected.number?.e164;
    setBusy(button, true, 'Publishing…');
    await publish(selected);
  } catch (error) {
    showResult('#publishResult', error.message, 'error');
  } finally {
    setBusy(button, false);
  }
});

$('#publishWithoutNumber').addEventListener('click', async () => {
  const button = $('#publishWithoutNumber');
  try {
    setBusy(button, true, 'Publishing…');
    await publish(null);
  } catch (error) {
    showResult('#publishResult', error.message, 'error');
  } finally {
    setBusy(button, false);
  }
});

$$('.back').forEach((button) => button.addEventListener('click', () => goTo(button.dataset.target)));
$('#openPortal').addEventListener('click', () => openPortal());
$('#openDebug').addEventListener('click', () => openDebugWindow());
$('#openIntegrations').addEventListener('click', () => openPortal('https://assistant.ringcentral.com/'));
$('#openAgentProfile').addEventListener('click', () => {
  try {
    openPortal(buildAgentProfileUrl(state.assistantId, state.versionId));
  } catch (error) {
    toast(error.message);
  }
});
$('#saveClaude').addEventListener('click', async () => {
  const enteredKey = $('#claudeApiKey').value.trim();
  const enabled = $('#claudeEnabled').checked;
  const model = $('#claudeModel').value.trim() || 'claude-sonnet-4-20250514';
  const apiKey = enteredKey || claudeSettings.apiKey;
  if (enabled && !apiKey) {
    toast('Enter an Anthropic API key before enabling Claude.');
    return;
  }
  claudeSettings = { enabled, apiKey, model };
  await chrome.storage.local.set({ [CLAUDE_SETTINGS_KEY]: claudeSettings });
  renderClaudeSettings();
  toast(enabled ? 'Claude conversation engine enabled.' : 'Claude conversation engine disabled.');
});
$('#showSetup').addEventListener('click', () => setActiveView('setup'));
$('#showChat').addEventListener('click', () => setActiveView('chat'));
$('#chatForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#chatInput');
  const message = input.value;
  input.value = '';
  await handleChat(message);
});
$$('[data-chat]').forEach((button) => button.addEventListener('click', () => handleChat(button.dataset.chat)));

$('#resetLocal').addEventListener('click', async () => {
  await chrome.storage.local.remove(STATE_KEY);
  state = {
    ...DEFAULT_STATE,
    selectedSkills: { ...DEFAULT_STATE.selectedSkills },
    completed: [],
    phoneRecords: [],
    chatMessages: [...DEFAULT_STATE.chatMessages]
  };
  render();
  toast('Local setup state reset.');
});

await loadState();
render();
await refreshAuth();
setInterval(refreshAuth, 5000);
