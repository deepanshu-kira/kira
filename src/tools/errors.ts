import { GoogleNeedsWrite, GoogleNotConnected } from '../google/client.ts';
import { IgError, IgNotConnected } from '../instagram/client.ts';

/** A refusal with a message that is safe and useful to show Boss as-is. */
export class ToolRefusal extends Error {}

/** Friendly sentence for errors we know about, or null for anything unexpected (those stay generic and are logged). */
export function friendlyError(e: unknown): string | null {
  if (e instanceof ToolRefusal) return e.message;
  if (e instanceof GoogleNotConnected) return 'Google connect nahi hai (ya login expire ho gaya). KIRA app > Settings > "Google jodo (mail bhejna ke saath)" dabao.';
  if (e instanceof GoogleNeedsWrite) return 'Google ne likhne ki permission nahi di. KIRA app > Settings > "Google jodo (mail bhejna ke saath)" dabao aur Allow karo.';
  if (e instanceof IgNotConnected) return 'Instagram jodi nahi hai (ya login expire ho gaya). Dashboard > Instagram tab mein "Instagram jodo" dabao.';
  if (e instanceof IgError) return e.message;
  return null;
}
