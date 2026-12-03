import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const LOCK_WAIT_MS = 5000;

/**
 * Cross-tab lock for login refreshes, with a time limit. The default waits forever,
 * so one stuck or sleeping tab holding the lock froze sign-in in every other tab.
 * Here, after 5 s we take the lock over and carry on.
 */
async function lockWithTimeout<R>(name: string, _acquireTimeout: number, fn: () => Promise<R>): Promise<R> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks?.request) return fn();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOCK_WAIT_MS);
  try {
    return await locks.request(name, { mode: "exclusive", signal: controller.signal }, async () => {
      clearTimeout(timer);
      return await fn();
    });
  } catch (e) {
    clearTimeout(timer);
    if ((e as Error)?.name === "AbortError") {
      console.warn(`Login lock "${name}" was held too long by another tab; taking it over.`);
      return await locks.request(name, { mode: "exclusive", steal: true }, async () => await fn());
    }
    throw e;
  }
}

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: window.localStorage,
    persistSession: true,
    autoRefreshToken: true,
    lock: lockWithTimeout,
  }
});
