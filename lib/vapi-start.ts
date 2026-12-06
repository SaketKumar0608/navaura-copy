/**
 * Start a Vapi assistant with public-key authentication using only its
 * published assistant ID. Model/transcriber/voice configuration belongs on
 * the published Vapi assistant, not in a browser call payload.
 */
export interface PublishedVapiClient<TCall = unknown> {
  start: (assistantId: string) => Promise<TCall | null>;
}

export function startPublishedVapiAssistant<TCall>(
  client: PublishedVapiClient<TCall>,
  assistantId: string,
): Promise<TCall | null> {
  const id = assistantId.trim();
  if (!id) throw new Error('Vapi assistant ID is not configured.');
  return client.start(id);
}
