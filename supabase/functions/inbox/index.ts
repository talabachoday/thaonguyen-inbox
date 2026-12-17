// Điểm vào của Supabase Edge Function "inbox" (Deno)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { makeHandler } from './core.js';

Deno.serve(makeHandler({ createClient, env: (k: string) => Deno.env.get(k) || '' }));
