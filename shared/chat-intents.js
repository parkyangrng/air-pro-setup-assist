const normalize = (value) => String(value || '').trim().toLowerCase();

export function isNewAgentSetupRequest(message) {
  const text = normalize(message);
  return /\b(?:set\s*up|setup|create|build|add|start|make)\b[\s\S]*\b(?:new\s+)?(?:agent|assistant)\b/.test(text)
    || /\bnew\s+(?:agent|assistant)\b/.test(text);
}

export function isAffirmative(message) {
  const text = normalize(message).replace(/[,!.?]+/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(?:yes|yes please|yeah|sure|okay|ok|please do|go ahead|take me there|do it|start it|start the wizard)$/.test(text);
}

export function isNegative(message) {
  const text = normalize(message).replace(/[,!.?]+/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(?:no|no thanks|not now|cancel|stay here|keep chatting)$/.test(text);
}
