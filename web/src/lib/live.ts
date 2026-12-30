/** One server-sent event stream for the whole app. Pages subscribe to topics. */
type Listener = (message: Record<string, unknown>) => void;

const listeners = new Map<string, Set<Listener>>();
let source: EventSource | null = null;
let wasOpen = false;

export function onTopic(topic: string, listener: Listener): () => void {
  const group = listeners.get(topic) ?? new Set();
  listeners.set(topic, group);
  group.add(listener);
  return () => group.delete(listener);
}

export function connect() {
  if (source) return;
  source = new EventSource('/api/events');
  source.onmessage = (event) => {
    const message = JSON.parse(event.data);
    listeners.get(message.topic)?.forEach((f) => f(message));
  };
  source.onopen = () => {
    // After a dropped connection something may have been missed, so every page loads again.
    if (wasOpen) listeners.forEach((group) => group.forEach((f) => f({})));
    wasOpen = true;
  };
}

export function disconnect() {
  source?.close();
  source = null;
  wasOpen = false;
}
