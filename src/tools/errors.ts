import { GoogleNeedsWrite, GoogleNotConnected } from '../google/client.ts';

/** A refusal with a message that is safe and useful to show Boss as-is. */
export class ToolRefusal extends Error {}

/** Friendly sentence for errors we know about, or null for anything unexpected (those stay generic and are logged). */
export function friendlyError(e: unknown): string | null {
  if (e instanceof ToolRefusal) return e.message;
  if (e instanceof GoogleNotConnected) return 'Google connect nahi hai (ya login expire ho gaya). Boss se kaho: /connect_google';
  if (e instanceof GoogleNeedsWrite) return 'Google ne likhne ki permission nahi di. Telegram par /connect_google write bhejo aur Allow karo.';
  return null;
}
