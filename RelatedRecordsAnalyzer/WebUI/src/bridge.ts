// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Message bridge to the C# host (WebView2). Outside WebView2 (a normal browser) a demo host with sample data is used.

import { demoCall } from "./demo";

type Handler = (data: any) => void;

interface HostMessage {
  type: "response" | "event";
  id?: number;
  ok?: boolean;
  result?: any;
  error?: string;
  name?: string;
  data?: any;
}

const webview: any = (window as any).chrome?.webview;
export const isDemo = !webview;

let nextId = 1;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const handlers = new Map<string, Set<Handler>>();

export function emit(name: string, data: any) {
  handlers.get(name)?.forEach((h) => h(data));
}

if (webview) {
  webview.addEventListener("message", (e: any) => {
    const msg: HostMessage = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
    if (msg.type === "response" && msg.id != null) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error || "Unknown error"));
    } else if (msg.type === "event" && msg.name) {
      emit(msg.name, msg.data);
    }
  });
}

/** Calls a method on the C# host and returns its result. */
export function call<T = any>(method: string, args: Record<string, any> = {}): Promise<T> {
  if (!webview) {
    return demoCall(method, args) as Promise<T>;
  }
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    webview.postMessage({ id, method, args });
  });
}

/** Subscribes to an event pushed by the host (progress, connection, ...). Returns an unsubscribe function. */
export function on(name: string, handler: Handler): () => void {
  if (!handlers.has(name)) handlers.set(name, new Set());
  handlers.get(name)!.add(handler);
  return () => handlers.get(name)!.delete(handler);
}
